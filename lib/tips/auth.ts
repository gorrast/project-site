import type { AuthError } from '@supabase/supabase-js'
import type { TextKey } from './text'

/** Only paths inside /tips, so a crafted ?next= cannot send anyone to another site. */
export function safeNext(next: string | null): string {
  return next && /^\/tips(\/[\w\-/]*)?$/.test(next) ? next : '/tips'
}

export function authErrorKey(error: AuthError): TextKey {
  switch (error.code) {
    case 'invalid_credentials':
      return 'errCredentials'
    case 'email_not_confirmed':
      return 'errUnconfirmed'
    case 'weak_password':
      return 'errPassword'
    case 'same_password':
      return 'errSamePassword'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'errRate'
    case 'otp_expired':
      return 'errLink'
    case 'user_banned':
      return 'errBanned'
  }
  // The profile trigger rejected the row. The name is checked just before, so this is the rare race.
  if (error.message.includes('Database error saving new user')) return 'errNames'
  return 'errGeneric'
}
