import { useState } from 'react'
import { rememberReturnRoute } from './signedInNavigation'
import { supabase } from './supabase'

export const supportsPasskeys = () => typeof window !== 'undefined' && 'PublicKeyCredential' in window

/** `problem`: what went wrong, in words. Without one, a passkey has signed them in, Google has taken over, or the link is sent. */
export type SignInAnswer = { problem?: string }

/** The ways to sign in to North, one at a time. `onLeave` runs before one that comes back to North's address. */
export function useSignIn(onLeave: () => void | Promise<void> = rememberReturnRoute) {
  const [busy, setBusy] = useState(false)
  const sign = async (work: (auth: NonNullable<typeof supabase>['auth']) => Promise<{ error: { message: string } | null }>, failed: string): Promise<SignInAnswer> => {
    if (!supabase || busy) return { problem: failed }
    setBusy(true)
    try {
      const { error } = await work(supabase.auth)
      return error ? { problem: error.message } : {}
    } catch {
      return { problem: failed }
    } finally {
      setBusy(false)
    }
  }
  const home = () => new URL(import.meta.env.BASE_URL, window.location.origin).toString()
  return {
    busy,
    passkey: () => sign(auth => auth.signInWithPasskey(), 'Passkey sign-in could not be completed. Try again or use another sign-in option.'),
    google: () => sign(async auth => { await onLeave(); return auth.signInWithOAuth({ provider: 'google', options: { redirectTo: home() } }) }, 'Google sign-in could not be started. Try again or use another sign-in option.'),
    sendLink: (email: string) => sign(async auth => { await onLeave(); return auth.signInWithOtp({ email, options: { emailRedirectTo: home() } }) }, 'The sign-in link could not be sent. Please try again.'),
  }
}
