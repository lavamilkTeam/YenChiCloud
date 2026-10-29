"""Exercise the shipped collector executable with isolated process/filesystem inputs."""
import contextlib
import io
import json
from pathlib import Path
import runpy
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

COLLECTOR = Path(__file__).resolve().parents[2] / 'packages/inventory-server/lib/collector/scan.py'


class CollectorTests(unittest.TestCase):
    def test_real_sqlite_and_sql_adapters_only_return_user_identity_columns(self):
        with tempfile.TemporaryDirectory() as temporary:
            database = Path(temporary) / 'users.db'
            with sqlite3.connect(database) as connection:
                connection.executescript("CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, email TEXT, password_hash TEXT); CREATE TABLE sessions(id TEXT, username TEXT, token TEXT);")
                connection.executemany('INSERT INTO users VALUES(?,?,?,?)', [(str(i).zfill(3), 'member-' + str(i), 'person@example.test', 'SECRET_PASSWORD') for i in range(201)])
                connection.execute("INSERT INTO sessions VALUES('session', 'member', 'SECRET_SESSION')")
            queries = []

            def process(args, **_kwargs):
                output = ''
                if args[:2] == ['docker', 'ps']:
                    output = 'mysql-fixture\nweb-fixture'
                elif args[:2] == ['docker', 'inspect']:
                    mysql = args[-1] == 'mysql-fixture'
                    output = json.dumps(dict(name=args[-1], image='mysql:8' if mysql else 'node:24', state='running', ports={},
                                             mounts=[] if mysql else [dict(Type='bind', Source=temporary, Destination='/app')]))
                elif args[:2] == ['docker', 'exec']:
                    sql = args[-1]
                    if 'information_schema.COLUMNS' in sql:
                        output = '\n'.join('fixture`db\tusers\t' + column + '\ttext' for column in ['id', 'username', 'password_hash'])
                    else:
                        queries.append(sql)
                        output = json.dumps(dict(id='sql-user', name='SQL member'))
                elif args[0] == 'runuser':
                    sql = args[-1]
                    if 'json_build_object' in sql:
                        output = json.dumps(dict(location='/test/data', port='5432', databases=['fixture_db']))
                    elif 'information_schema.columns' in sql:
                        output = '\n'.join(json.dumps(dict(table_schema='public', table_name='account_users', column_name=c, data_type='text')) for c in ['id', 'display_name', 'password_hash'])
                    else:
                        queries.append(sql)
                        output = json.dumps(dict(id='pg-user', name='PG member'))
                elif args[0] != 'systemctl':
                    raise AssertionError('unexpected subprocess')
                return subprocess.CompletedProcess(args, 0, output, '')

            import os.path
            real_isfile = os.path.isfile
            capture = io.StringIO()
            with patch('subprocess.run', side_effect=process), patch('glob.glob', return_value=[]), patch('os.path.isfile', side_effect=lambda p: p == '/www/server/pgsql/bin/psql' or real_isfile(p)), contextlib.redirect_stdout(capture):
                runpy.run_path(str(COLLECTOR), run_name='__main__')
            data = json.loads(capture.getvalue())
            tables = [t for db in data['databases'] for t in db.get('userTables', [])]
            self.assertEqual(len(tables), 3)
            sqlite_users = next(db for db in data['databases'] if db['engine'] == 'SQLite')['userTables'][0]
            self.assertEqual(len(sqlite_users['records']), 200)
            self.assertTrue(sqlite_users['truncated'])
            self.assertEqual(sqlite_users['records'][0]['id'], '000')
            self.assertEqual({t['status'] for t in tables}, {'ready'})
            self.assertNotIn('SECRET_', capture.getvalue())
            self.assertEqual(len(queries), 2)
            for sql in queries:
                self.assertIn('READ ONLY', sql)
                self.assertIn('LIMIT 201', sql)
                self.assertNotIn('password_hash', sql)
                self.assertNotIn('SELECT *', sql)
            self.assertIn('`fixture``db`.`users`', queries[0])
            with sqlite3.connect(database) as connection:
                self.assertEqual(connection.execute('SELECT COUNT(*) FROM users').fetchone()[0], 201)

    def test_nginx_reverse_proxy_sites_without_roots_are_discovered(self):
        capture = io.StringIO()
        configs = ['/etc/nginx/sites-enabled/proxy', '/etc/nginx/sites-enabled/default']
        def read_config(path, **_kwargs):
            return 'server {\n server_name _ localhost 127.0.0.1;\n}' if path.name == 'default' else 'server {\n server_name proxy.example.test;\n location / { proxy_pass http://127.0.0.1:8080; }\n}'
        with patch('subprocess.run', return_value=subprocess.CompletedProcess([], 0, '', '')), patch('glob.glob', return_value=configs), patch('pathlib.Path.read_text', read_config), patch('os.path.isfile', return_value=False), contextlib.redirect_stdout(capture):
            runpy.run_path(str(COLLECTOR), run_name='__main__')
        sites = json.loads(capture.getvalue())['sites']
        self.assertEqual(sites, [dict(name='proxy.example.test', path='', status='配置已发现', source='Nginx 配置')])

    def test_user_query_failure_keeps_schema_and_reports_unavailable(self):
        def process(args, **_kwargs):
            output = ''
            if args[:2] == ['docker', 'ps']:
                output = 'db'
            elif args[:2] == ['docker', 'inspect']:
                output = json.dumps(dict(name='db', image='mysql:8', state='running', ports={}, mounts=[]))
            elif args[:2] == ['docker', 'exec']:
                if 'information_schema.COLUMNS' in args[-1]:
                    output = 'fixture\tusers\tid\ttext\nfixture\tusers\tusername\ttext'
                else:
                    return subprocess.CompletedProcess(args, 1, '', 'SECRET_CONNECTION')
            return subprocess.CompletedProcess(args, 0, output, '')
        capture = io.StringIO()
        with patch('subprocess.run', side_effect=process), patch('glob.glob', return_value=[]), patch('os.path.isfile', return_value=False), contextlib.redirect_stdout(capture):
            runpy.run_path(str(COLLECTOR), run_name='__main__')
        data = json.loads(capture.getvalue())
        self.assertEqual(data['databases'][0]['userTables'][0]['status'], 'error')
        self.assertEqual(data['databases'][0]['userTables'][0]['records'], [])
        self.assertIn('users 的用户记录读取受限', data['issues'])
        self.assertNotIn('SECRET_CONNECTION', capture.getvalue())


if __name__ == '__main__':
    unittest.main()
