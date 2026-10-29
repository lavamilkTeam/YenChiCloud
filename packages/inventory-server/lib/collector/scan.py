"""Read-only Linux/BaoTa inventory. Metadata and allow-listed user identities cross stdout."""
import glob
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import time

result = dict(sites=[], services=[], databases=[], files=[], issues=[])
started = time.monotonic()
roots = set()
sqlite_paths = set()
db_paths = set()
MAX_FILES = 30000


def issue(message):
    if message not in result['issues']:
        result['issues'].append(message)


def command(args, timeout=8):
    if time.monotonic() - started > 48:
        raise RuntimeError('deadline')
    response = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if response.returncode:
        raise RuntimeError('command unavailable')
    if len(response.stdout) > 3000000:
        raise RuntimeError('output limit')
    return response.stdout


def sqlite_open(path):
    db = sqlite3.connect(Path(path).as_uri() + '?mode=ro', uri=True, timeout=2)
    db.execute('PRAGMA query_only=ON')
    db.set_progress_handler(lambda: int(time.monotonic() - started > 48), 1000)
    return db


def panel_rows(file, table, fields):
    if not os.path.isfile(file):
        return []
    db = sqlite_open(file)
    try:
        columns = {r[1] for r in db.execute('PRAGMA table_info("' + table + '")')}
        selected = [f for f in fields if f in columns]
        if not selected:
            return []
        values = db.execute('SELECT ' + ','.join('"' + x + '"' for x in selected) + ' FROM "' + table + '" LIMIT 501').fetchall()
        if len(values) > 500:
            issue('宝塔登记项目超过 500 项，清单不完整')
        return [dict(zip(selected, r)) for r in values[:500]]
    finally:
        db.close()


# Keep the identity field policy aligned with lib/user-fields.ts. SQL only selects
# these columns; passwords, sessions, tokens and arbitrary profile JSON stay in DB.
user_table_count = 0


def user_fields(table, columns):
    if not re.search(r'(?:^|_)(?:users?|accounts?)$', table.split('.')[-1], re.I):
        return None
    aliases = dict(id=['id', 'user_id', 'uid', 'github_id'],
                   name=['display_name', 'username', 'user_name', 'login', 'name', 'nickname'],
                   email=['email', 'email_address'], status=['status'], createdAt=['created_at', 'created'])
    fields = {key: next((name for name in names if name in columns), None) for key, names in aliases.items()}
    return {key: value for key, value in fields.items() if value} if fields['id'] and (fields['name'] or fields['email']) else None


def identifier(value, engine):
    quote = '`' if engine == 'MySQL' else '"'
    return quote + value.replace(quote, quote * 2) + quote


def read_users(tables, engine, query, database=None):
    global user_table_count
    output = []
    for table in tables:
        fields = user_fields(table['name'], [c['name'] for c in table['columns']])
        if not fields:
            continue
        entry = dict(name=table['name'], status='error', truncated=False, records=[])
        output.append(entry)
        if user_table_count >= 10:
            issue('远程用户表扫描达到 10 个上限，部分用户记录未读取')
            continue
        user_table_count += 1
        try:
            q = lambda value: identifier(value, engine)
            parts = [database, table['name']] if engine == 'MySQL' else table['name'].split('.', 1) if engine == 'PostgreSQL' else [table['name']]
            target = '.'.join(q(part) for part in parts)
            projection = ','.join(('substr(CAST(' + q(column) + ' AS TEXT),1,160)' if engine == 'SQLite' else
                                   'LEFT(CAST(' + q(column) + (' AS CHAR),160)' if engine == 'MySQL' else ' AS TEXT),160)')) + ' AS ' + q(key) for key, column in fields.items())
            select = 'SELECT ' + projection + ' FROM ' + target + ' ORDER BY ' + q(fields['id']) + ' LIMIT 201'
            if engine == 'MySQL':
                pairs = ','.join("'" + key + "'," + q(key) for key in fields)
                sql = 'START TRANSACTION READ ONLY; SELECT /*+ MAX_EXECUTION_TIME(3000) */ JSON_OBJECT(' + pairs + ') FROM (' + select + ') AS selected_users; COMMIT;'
                records = [json.loads(line) for line in query(sql).splitlines() if line.strip()]
            elif engine == 'PostgreSQL':
                records = [json.loads(line) for line in query('SELECT row_to_json(selected_users) FROM (' + select + ') selected_users').splitlines() if line.strip()]
            else:
                records = [dict(zip(fields, row)) for row in query(select)]
            entry.update(status='ready', truncated=len(records) > 200, records=records[:200])
        except Exception:
            issue(table['name'] + ' 的用户记录读取受限')
    return output


for file in ['/www/server/panel/data/db/site.db', '/www/server/panel/data/default.db']:
    try:
        for item in panel_rows(file, 'sites', ['name', 'path', 'status']):
            if any(s['name'] == item.get('name') for s in result['sites']):
                continue
            result['sites'].append(dict(name=str(item.get('name', '')), path=str(item.get('path', '')),
                                        status='已启用' if str(item.get('status')) == '1' else '已停用', source='宝塔站点登记'))
            if item.get('path'):
                roots.add(os.path.realpath(item['path']))
    except Exception:
        issue('部分宝塔站点登记不可读取')

for file in ['/www/server/panel/data/db/database.db', '/www/server/panel/data/default.db']:
    try:
        for item in panel_rows(file, 'databases', ['name', 'type', 'db_type']):
            name = str(item.get('name', ''))
            # New BaoTa uses type for the engine; db_type=0 means local storage.
            engine = item.get('type') or (item.get('db_type') if isinstance(item.get('db_type'), str) else '') or 'MySQL'
            engine = {'pgsql': 'PostgreSQL', 'postgres': 'PostgreSQL', 'postgresql': 'PostgreSQL', 'mysql': 'MySQL'}.get(engine.lower(), engine)
            if any(d['name'] == name and d['engine'] == engine for d in result['databases']):
                continue
            result['databases'].append(dict(name=name, engine=engine,
                host='服务器', endpoint='待确认', location='待确认', source='宝塔数据库登记', tables=[], status='仅登记信息'))
    except Exception:
        issue('部分宝塔数据库登记不可读取')

# Nginx configuration can include sites absent from the panel registry.
for file in sorted(set(glob.glob('/www/server/panel/vhost/nginx/*.conf') + glob.glob('/etc/nginx/sites-enabled/*') + glob.glob('/etc/nginx/conf.d/*.conf')))[:200]:
    try:
        content = Path(file).read_text(errors='replace')[:500000]
        names = re.findall(r'^\s*server_name\s+([^;]+);', content, re.M)
        paths = re.findall(r'^\s*root\s+([^;]+);', content, re.M)
        names = sorted({name for group in names for name in group.split() if name not in ['_', 'localhost', '127.0.0.1', '::1', '""', "''"] and not name.startswith('$')})
        if not names:
            continue
        path = (paths[0] if paths else '').strip().strip('"\'')
        if '$' in path or (path and not path.startswith('/')):
            continue
        if not any(set(s['name'].split()) & set(names) for s in result['sites']):
            result['sites'].append(dict(name=' '.join(names), path=path, status='配置已发现', source='宝塔 Nginx 配置' if file.startswith('/www/server/panel/') else 'Nginx 配置'))
        if path:
            roots.add(os.path.realpath(path))
    except Exception:
        issue('部分 Nginx 站点配置不可读取')

try:
    for line in command(['systemctl', 'list-units', '--type=service', '--all', '--no-legend', '--plain', '--no-pager']).splitlines()[:500]:
        parts = line.split()
        if len(parts) < 4:
            continue
        name, _, active, sub = parts[:4]
        result['services'].append(dict(name=name, kind='系统服务', status='运行中' if active == 'active' else '异常' if active == 'failed' else '已停止',
            location='systemd', ports='', source='systemctl · ' + sub))
except Exception:
    issue('无法读取 systemd 服务清单')

try:
    names = command(['docker', 'ps', '-a', '--format', '{{.Names}}']).splitlines()
    if len(names) > 100:
        issue('容器超过 100 个，清单不完整')
    for name in names[:100]:
        try:
            template = '{"name":{{json .Name}},"image":{{json .Config.Image}},"state":{{json .State.Status}},"mounts":{{json .Mounts}},"ports":{{json .NetworkSettings.Ports}}}'
            container = json.loads(command(['docker', 'inspect', '--format', template, name]))
            mounts = container.get('mounts', [])
            ports = ', '.join(str(b['HostIp']) + ':' + str(b['HostPort']) + ' → ' + key for key, bindings in (container.get('ports') or {}).items() for b in (bindings or []))
            location = '; '.join(m['Source'] + ' → ' + m['Destination'] for m in mounts)
            result['services'].append(dict(name=name, kind='Docker', status='运行中' if container['state'] == 'running' else '已停止',
                location=location, ports=ports, source=container['image'].split('@')[0]))
            engine = 'MySQL' if re.search(r'(^|/)(mysql|mariadb)(:|@|$)', container['image']) else 'PostgreSQL' if re.search(r'(^|/)postgres(:|@|$)', container['image']) else None
            for mount in mounts:
                source = mount['Source']
                if engine:
                    db_paths.add(os.path.realpath(source))
                elif mount['Type'] in ['bind', 'volume'] and os.path.isdir(source) and source not in ['/', '/proc', '/sys', '/dev', '/run']:
                    roots.add(os.path.realpath(source))
            if not engine:
                continue
            columns = []
            status = '已读取结构'
            try:
                if container['state'] != 'running':
                    raise RuntimeError('stopped')
                if engine == 'MySQL':
                    sql = "SELECT TABLE_SCHEMA,TABLE_NAME,COLUMN_NAME,COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA NOT IN ('mysql','sys','performance_schema','information_schema') ORDER BY TABLE_SCHEMA,TABLE_NAME,ORDINAL_POSITION LIMIT 10001"
                    script = 'if [ -n "$MYSQL_ROOT_PASSWORD" ]; then export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; u=root; else export MYSQL_PWD="$MYSQL_PASSWORD"; u="$MYSQL_USER"; fi; exec mysql -u "$u" --batch --raw --skip-column-names -e "$1"'
                    output = command(['docker', 'exec', name, 'sh', '-c', script, 'inventory', sql])
                else:
                    sql = "SELECT current_database(),table_schema||'.'||table_name,column_name,data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema,table_name,ordinal_position LIMIT 10001"
                    script = 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -q -w -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-postgres}" -At -F "\t" -c "$1"'
                    output = command(['docker', 'exec', name, 'sh', '-c', script, 'inventory', sql])
                    issue('远程 PostgreSQL 仅扫描容器默认数据库，其他数据库需单独配置')
                columns = [line.split('\t', 3) for line in output.splitlines() if len(line.split('\t', 3)) == 4]
                if len(columns) > 10000:
                    issue(name + ' 的字段数达到 10000 上限，结构结果不完整')
                columns = columns[:10000]
            except Exception:
                status = '结构读取受限'
                issue(name + ' 的数据库结构不可读取，已保留位置')
            databases = {}
            for database, table, column, column_type in columns:
                tables = databases.setdefault(database, {})
                tables.setdefault(table, []).append(dict(name=column, type=column_type))
            if not databases:
                databases[name] = {}
            for database, tables in databases.items():
                table_list = [dict(name=t, columns=c) for t, c in tables.items()]
                user_tables = read_users(table_list, engine, lambda sql: command(['docker', 'exec', name, 'sh', '-c', script, 'inventory', ("BEGIN READ ONLY; SET LOCAL statement_timeout='3s'; " + sql + '; COMMIT;') if engine == 'PostgreSQL' else sql]), database) if status == '已读取结构' else []
                result['databases'].append(dict(name=database, engine=engine, host='服务器', endpoint=name + (' · ' + ports if ports else ' · 容器内'),
                    location=location or '容器文件系统（无挂载）', source='Docker / 系统目录', status=status,
                    tables=table_list, usersScanned=status == '已读取结构', userTables=user_tables))
        except Exception:
            issue(name + ' 的容器元数据不可读取')
except Exception:
    issue('Docker 清单不可读取')

# BaoTa installs PostgreSQL outside Docker. Use local peer authentication and
# bounded read-only SQL; application code receives only allow-listed identities.
psql = '/www/server/pgsql/bin/psql'
if os.path.isfile(psql):
    try:
        def pg_metadata(database, sql):
            transaction = "BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; " + sql + '; COMMIT;'
            return command(['runuser', '-u', 'postgres', '--', psql, '-X', '-q', '-A', '-t', '-w', '--dbname=' + database, '-c', transaction])

        info = json.loads(pg_metadata('postgres', "SELECT json_build_object('location',current_setting('data_directory'),'port',current_setting('port'),'databases',(SELECT json_agg(datname ORDER BY datname) FROM pg_database WHERE NOT datistemplate AND datname<>'postgres'))"))
        databases = info['databases'] or []
        if len(databases) > 20:
            issue('宝塔 PostgreSQL 超过 20 个业务数据库，结构扫描不完整')
        for name in databases[:20]:
            tables = {}
            status = '已读取结构'
            try:
                output = pg_metadata(name, "SELECT row_to_json(c) FROM (SELECT table_schema,table_name,column_name,data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema,table_name,ordinal_position LIMIT 10001) c")
                rows = [json.loads(line) for line in output.splitlines() if line.strip()]
                if len(rows) > 10000:
                    issue(name + ' 的 PostgreSQL 字段数量超过扫描上限')
                for row in rows[:10000]:
                    table = row['table_schema'] + '.' + row['table_name']
                    tables.setdefault(table, []).append(dict(name=row['column_name'], type=row['data_type']))
            except Exception:
                status = '结构读取受限'
                issue(name + ' 的 PostgreSQL 结构不可读取')
            result['databases'] = [db for db in result['databases'] if not (db['name'] == name and db['source'] == '宝塔数据库登记' and db['engine'].lower() in ['pgsql', 'postgresql', 'postgres'])]
            table_list = [dict(name=t, columns=c) for t, c in tables.items()]
            user_tables = read_users(table_list, 'PostgreSQL', lambda sql: pg_metadata(name, sql)) if status == '已读取结构' else []
            result['databases'].append(dict(name=name, engine='PostgreSQL', host='服务器', endpoint='127.0.0.1:' + info['port'],
                location=info['location'], source='宝塔 PostgreSQL / 系统目录', status=status, tables=table_list, usersScanned=status == '已读取结构', userTables=user_tables))
    except Exception:
        issue('宝塔 PostgreSQL 系统目录不可读取')

# Include entire site project folders, not only the static document root.
try:
    for path in Path('/www/wwwroot').iterdir():
        if path.is_dir() and not path.is_symlink():
            roots.add(str(path.resolve()))
except Exception:
    issue('/www/wwwroot 目录不可读取')

roots = sorted(r for r in roots if r.startswith('/') and os.path.isdir(r) and r not in ['/', '/www', '/opt', '/var', '/usr'])
roots = [r for r in roots if not any(r.startswith(parent + '/') for parent in roots if parent != r)]
if len(roots) > 50:
    issue('文件根目录超过 50 个，文件扫描不完整')
groups = {}
visited = 0
excluded = {'node_modules', '.git', '.nuxt', '__pycache__', '.cache', 'venv', '.venv'}
doc = {'.pdf', '.doc', '.docx', '.odt', '.ppt', '.pptx', '.xls', '.xlsx', '.epub'}
text_extensions = {'.txt', '.md', '.mdx', '.rst', '.csv', '.log'}
code = {'.js', '.ts', '.vue', '.html', '.css', '.py', '.go', '.java', '.php', '.c', '.h', '.cpp', '.json', '.yaml', '.yml', '.toml', '.xml', '.sh'}


def walk_error(_error):
    issue('部分文件目录因权限限制未扫描')


for root in roots[:50]:
    for directory, dirs, files in os.walk(root, followlinks=False, onerror=walk_error):
        dirs[:] = [d for d in dirs if d not in excluded and not os.path.islink(os.path.join(directory, d)) and os.path.realpath(os.path.join(directory, d)) not in db_paths]
        if directory.count(os.sep) - root.count(os.sep) >= 12:
            if dirs:
                issue('部分目录超过 12 层，文件扫描不完整')
            dirs[:] = []
        if visited >= MAX_FILES or time.monotonic() - started > 45:
            issue('文件扫描达到数量或时间上限，结果不完整')
            break
        for file in files:
            if visited >= MAX_FILES:
                issue('文件扫描达到 30000 文件上限，结果不完整')
                break
            visited += 1
            path = os.path.join(directory, file)
            if os.path.islink(path) or file.startswith('.env') or file.endswith(('.pem', '.key')) or file in ['id_rsa', 'id_ed25519']:
                continue
            suffix = Path(file).suffix.lower()
            category = '文档' if suffix in doc else '文本' if suffix in text_extensions else '代码与配置' if suffix in code else '图片' if suffix in {'.jpg', '.jpeg', '.png', '.svg', '.gif', '.webp', '.ico'} else '音视频' if suffix in {'.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg'} else '数据库文件' if suffix in {'.db', '.sqlite', '.sqlite3'} else '其他'
            try:
                size = os.stat(path, follow_symlinks=False).st_size
            except OSError:
                issue('部分文件元数据不可读取')
                continue
            group = groups.setdefault((root, category), dict(root=root, category=category, count=0, bytes=0, examples=[]))
            group['count'] += 1
            group['bytes'] += size
            if len(group['examples']) < 3:
                group['examples'].append(path)
            if suffix in {'.db', '.sqlite', '.sqlite3'}:
                sqlite_paths.add(path)
result['files'] = list(groups.values())

if len(sqlite_paths) > 30:
    issue('SQLite 文件超过 30 个，仅读取前 30 个结构')
for file in sorted(sqlite_paths)[:30]:
    try:
        db = sqlite_open(file)
        try:
            names = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 501").fetchall()
            if len(names) > 500:
                issue(file + ' 的表数量超过上限')
            tables = []
            for name, in names[:500]:
                columns = db.execute('PRAGMA table_info("' + name.replace('"', '""') + '")').fetchall()
                tables.append(dict(name=name, columns=[dict(name=c[1], type=c[2] or '未声明') for c in columns]))
            result['databases'].append(dict(name=Path(file).name, engine='SQLite', host='服务器', endpoint='文件数据库',
                location=file, source='SQLite 只读扫描', tables=tables, status='已读取结构', usersScanned=True,
                userTables=read_users(tables, 'SQLite', lambda sql: db.execute(sql).fetchall())))
        finally:
            db.close()
    except Exception:
        issue(file + ' 的 SQLite 结构不可读取')

if not result['sites']:
    issue('未发现宝塔站点，可能不存在面板或缺少读取权限')
print(json.dumps(result, ensure_ascii=False))
