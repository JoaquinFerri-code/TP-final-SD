'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthBrand } from '@/components/AuthBrand';
import { ErrorMessage } from '@/components/ErrorMessage';
import { GuestOnly, useNextPath } from '@/components/GuestOnly';
import { useSession } from '@/components/SessionProvider';
import { TextField } from '@/components/TextField';
import {
  splitServerErrors,
  validateLogin,
  type FieldErrors,
} from '@/lib/forms';
import { ApiError, toApiError } from '@/lib/problem';

const FIELDS = ['email', 'password'] as const;

export function LoginForm() {
  const session = useSession();
  const next = useNextPath();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    const errors = validateLogin({ email, password });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await session.login({ email, password });
      // GuestOnly lleva a `next` cuando la sesión queda iniciada.
    } catch (error) {
      const problem = toApiError(error);
      if (problem.status === 401) {
        // INVALID_CREDENTIALS (o el texto que use otro backend): mensaje propio y claro.
        setFormError(
          new ApiError(
            401,
            problem.code,
            'Email o contraseña incorrectos',
            'Revisá los datos e intentá de nuevo.',
          ),
        );
      } else if (problem.status === 400) {
        const split = splitServerErrors(problem, FIELDS);
        setFieldErrors(split.fieldErrors);
        setFormError(split.rest);
      } else {
        setFormError(problem);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GuestOnly>
      <section className="card auth-card">
        <AuthBrand />
        <h1>Ingresar</h1>
        <form onSubmit={onSubmit} noValidate>
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={setEmail}
            error={fieldErrors.email}
            required
          />
          <TextField
            label="Contraseña"
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            error={fieldErrors.password}
            required
          />
          {formError && <ErrorMessage error={formError} />}
          <button
            type="submit"
            className="button button-block"
            disabled={submitting}
          >
            {submitting ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
        <p className="auth-switch">
          ¿No tenés cuenta?{' '}
          <Link
            href={
              next === '/mascotas'
                ? '/registro'
                : `/registro?next=${encodeURIComponent(next)}`
            }
          >
            Creá una
          </Link>
        </p>
      </section>
    </GuestOnly>
  );
}
