import { useState } from 'react'
import type { FormEvent } from 'react'
import { supportsPasskeys, useSignIn, type SignInAnswer } from '../state/useSignIn'
import { AccountScreen } from './AccountScreen'
import { Notice } from './ui'

export function AccountAccess() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [showEmail, setShowEmail] = useState(false)
  const { busy, passkey, google, sendLink } = useSignIn()

  const sign = async (way: () => Promise<SignInAnswer>, done = '') => { setMessage(''); setMessage((await way()).problem ?? done) }
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void sign(() => sendLink(email), 'Check your email for a sign-in link. You can safely close this page.')
  }

  return <AccountScreen>
    <p className="supporting">North Planner</p><h1>Save your budget</h1>
    <div className="account-options">
      <button className="button button--primary" type="button" onClick={() => void sign(passkey)} disabled={busy || !supportsPasskeys()}>
        {busy ? 'Please wait…' : 'Sign in with a passkey'}
      </button>
      {!supportsPasskeys() && <p className="supporting">Passkeys aren’t supported in this browser. Continue with Google or use an email link.</p>}
      <button className="button button--outline" type="button" onClick={() => void sign(google)} disabled={busy}>
        Continue with Google
      </button>
      <p className="supporting">New here? Continue with Google, then add a passkey.</p>
      <button className="button button--quiet" type="button" onClick={() => { setShowEmail(value => !value); setMessage('') }} aria-expanded={showEmail}>
        {showEmail ? 'Hide email sign-in' : 'Use an email sign-in link'}
      </button>
    </div>
    {showEmail && <form className="spending-form" onSubmit={send}>
      <label className="spending-field">Email address
        <input id="account-email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
      </label>
      <button className="button button--outline" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
    </form>}
    {message && <Notice>{message}</Notice>}
  </AccountScreen>
}
