'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthBrand } from '@/components/AuthBrand';
import { ErrorMessage } from '@/components/ErrorMessage';
import { GuestOnly, useNextPath } from '@/components/GuestOnly';
import { useSession } from '@/components/SessionProvider';
import { TextField } from '@/components/TextField';
import { isEmailTaken } from '@/lib/auth';
import {
  MIN_PASSWORD,
  splitServerErrors,
  validateRegister,
  type FieldErrors,
} from '@/lib/forms';
import { type ApiError, toApiError } from '@/lib/problem';

const FIELDS = ['name', 'email', 'password', 'phone'] as const;

export function RegisterForm() {
  const session = useSession();
  const next = useNextPath();
  const [values, setValues] = useState({
    name: '',
    email: '',
    password: '',
    passwordConfirm: '',
    phone: '',
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const set = (field: keyof typeof values) => (value: string) =>
    setValues((v) => ({ ...v, [field]: value }));

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setEmailTaken(false);
    const errors = validateRegister(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const { name, email, password, phone } = values;
      await session.register({ name, email, password, phone });
      // GuestOnly lleva a `next` cuando la sesión queda iniciada.
    } catch (error) {
      const problem = toApiError(error);
      if (isEmailTaken(problem)) {
        // EMAIL_ALREADY_EXISTS (nuestro backend) o EMAIL_TAKEN (otros grupos).
        setFieldErrors({ email: 'Ya hay una cuenta con este email.' });
        setEmailTaken(true);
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

  const loginLink =
    next === '/mascotas' ? '/login' : `/login?next=${encodeURIComponent(next)}`;

  return (
    <GuestOnly>
      <section className="card auth-card">
        <AuthBrand />
        <h1>Crear cuenta</h1>
        <form onSubmit={onSubmit} noValidate>
          <TextField
            label="Nombre"
            name="name"
            autoComplete="name"
            value={values.name}
            onChange={set('name')}
            error={fieldErrors.name}
            required
          />
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            value={values.email}
            onChange={set('email')}
            error={fieldErrors.email}
            required
          />
          {emailTaken && (
            <p className="field-hint">
              ¿Es tuya? <Link href={loginLink}>Ingresá con esa cuenta</Link>.
            </p>
          )}
          <TextField
            label="Contraseña"
            type="password"
            name="password"
            autoComplete="new-password"
            hint={`Al menos ${MIN_PASSWORD} caracteres.`}
            value={values.password}
            onChange={set('password')}
            error={fieldErrors.password}
            required
          />
          <TextField
            label="Repetir contraseña"
            type="password"
            name="passwordConfirm"
            autoComplete="new-password"
            value={values.passwordConfirm}
            onChange={set('passwordConfirm')}
            error={fieldErrors.passwordConfirm}
            required
          />
          <TextField
            label="Teléfono (opcional)"
            type="tel"
            name="phone"
            autoComplete="tel"
            value={values.phone}
            onChange={set('phone')}
            error={fieldErrors.phone}
          />
          {formError && <ErrorMessage error={formError} />}
          <button
            type="submit"
            className="button button-block"
            disabled={submitting}
          >
            {submitting ? 'Creando la cuenta…' : 'Crear cuenta'}
          </button>
        </form>
        <p className="auth-switch">
          ¿Ya tenés cuenta? <Link href={loginLink}>Ingresá</Link>
        </p>
      </section>
    </GuestOnly>
  );
}
