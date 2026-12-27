const errors: Record<string, string> = {
  AUTH: 'Sign in again to continue.',
  INPUT: 'Check the required fields and number format.',
  CODE: 'Incorrect code. Check the six digits.',
  EXPIRED: 'Code expired. Request a new code.',
  SMS_LIMIT: 'The shop has reached its monthly SMS limit. You can still browse the menu.',
  RATE: 'Too many requests. Wait before trying again.',
  STOCK: 'Insufficient stock for this time. Change the pack or slot.',
  ZONE: 'Outside our delivery area. Change address or choose pickup.',
  PIN: 'Pin conflicts with this area. Confirm the address manually or replace the pin.',
  SLOT: 'Slot unavailable. Refresh to choose another time.',
  COUPON: 'Coupon invalid or used up.',
  MINIMUM: 'Below the minimum order for this area.',
  CLOSED: 'Ordering is paused.',
  STALE: 'Details changed. Review a new total before ordering.',
  CAPTCHA: 'Complete the security check again.',
  DENIED: 'Access denied.',
  PAYMENT: 'Check payment details.',
  WIDGET_CAPTCHA:
    'The SMS service requires a different security check. Please tell the shop before retrying.',
  PROVIDER: 'Messaging is unavailable. Try later or contact the shop.',
}
export function explain(e: unknown) {
  const code = e instanceof Error ? e.message : String(e)
  return errors[code] || 'Could not confirm. Check your connection and try again.'
}
