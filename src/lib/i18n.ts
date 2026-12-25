export type T = (en: string, te: string) => string
const errors: Record<string, [string, string]> = {
  AUTH: ['Sign in again to continue.', 'మళ్లీ లాగిన్ చేయండి.'],
  INPUT: ['Check the required fields and number format.', 'వివరాలు, నంబరు సరిచూడండి.'],
  CODE: ['Incorrect code. Check the six digits.', 'కోడ్ సరికాదు. ఆరు అంకెలు సరిచూడండి.'],
  EXPIRED: ['Code expired. Request a new code.', 'గడువు ముగిసింది. కొత్త కోడ్ తీసుకోండి.'],
  RATE: ['Too many requests. Wait before trying again.', 'కొంత సమయం తర్వాత ప్రయత్నించండి.'],
  STOCK: [
    'Insufficient stock for this time. Change the pack or slot.',
    'ఈ సమయానికి సరిపడా నిల్వ లేదు. ప్యాక్ లేదా సమయం మార్చండి.',
  ],
  ZONE: [
    'Outside our delivery area. Change address or choose pickup.',
    'ఇక్కడికి డెలివరీ లేదు. చిరునామా మార్చండి లేదా దుకాణంలో తీసుకోండి.',
  ],
  PIN: [
    'Pin conflicts with this area. Confirm the address manually or replace the pin.',
    'స్థానం సరిపోలలేదు. చిరునామాను నిర్ధారించండి లేదా పిన్ మార్చండి.',
  ],
  SLOT: ['Slot unavailable. Refresh to choose another time.', 'ఈ సమయం అందుబాటులో లేదు. మళ్లీ లోడ్ చేయండి.'],
  COUPON: ['Coupon invalid or used up.', 'కూపన్ చెల్లదు లేదా అయిపోయింది.'],
  MINIMUM: ['Below the minimum order for this area.', 'కనీస ఆర్డర్ విలువ చేరలేదు.'],
  CLOSED: ['Ordering is paused.', 'ఆర్డర్లు తాత్కాలికంగా నిలిపివేశాం.'],
  STALE: ['Details changed. Review a new total before ordering.', 'వివరాలు మారాయి. కొత్త మొత్తం చూడండి.'],
  CAPTCHA: ['Complete the security check again.', 'భద్రతా తనిఖీ మళ్లీ చేయండి.'],
  DENIED: ['Access denied.', 'అనుమతి లేదు.'],
  PAYMENT: ['Check payment details.', 'చెల్లింపు వివరాలు చూడండి.'],
  PROVIDER: [
    'Messaging is unavailable. Try later or contact the shop.',
    'ప్రస్తుతం సందేశం పంపలేము. దుకాణాన్ని సంప్రదించండి.',
  ],
}
export function explain(e: unknown, t: T) {
  const a = errors[e instanceof Error ? e.message : String(e)]
  return a
    ? t(...a)
    : t(
        'Could not confirm. Check your connection and try again.',
        'నిర్ధారించలేకపోయాం. ఇంటర్నెట్ చూసి మళ్లీ ప్రయత్నించండి.',
      )
}
