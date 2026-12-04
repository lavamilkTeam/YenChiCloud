const minimumProductionAdminPasswordLength = 8
const placeholderPatterns = [
  /^admin123$/i,
  /^password$/i,
  /^admin$/i,
  /^default$/i,
  /^changeme$/i,
  /change[_-]?me/i,
  /replace/i,
  /generate/i,
  /example/i,
  /placeholder/i,
  /beforedeploy/i
]

export function getUnsafeProductionAdminPasswordReason(password: string | undefined): string | null {
  const trimmed = password?.trim()
  if (!trimmed) {
    return 'missing'
  }

  if (trimmed.length < minimumProductionAdminPasswordLength) {
    return `shorter than ${minimumProductionAdminPasswordLength} characters`
  }

  if (placeholderPatterns.some(pattern => pattern.test(trimmed))) {
    return 'default or placeholder value'
  }

  return null
}
