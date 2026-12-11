import React, { useState } from 'react';
import { api } from './client.js';

export function Status({request,empty}) {
  if (request.loading) return <p role="status">Loading…</p>;
  if (request.error) return <p role="alert" className="error">{request.error.message}</p>;
  if (empty && !request.data?.length) return <p className="muted">{empty}</p>;
  return null;
}
export function AccountForm({register = false,onDone}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  return <form className="stack panel narrow" onSubmit={async event => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(register ? '/auth/register' : '/auth/login',{method:'POST',body});
      await onDone();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }}>
    <h1>{register ? 'Create an account' : 'Sign in'}</h1>
    {register && <label>Name<input name="name" autoComplete="name" required maxLength="100"/></label>}
    <label>Email<input name="email" type="email" autoComplete="email" required/></label>
    <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
      minLength={register ? 12 : 1} maxLength="120" required/></label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button>
  </form>;
}
