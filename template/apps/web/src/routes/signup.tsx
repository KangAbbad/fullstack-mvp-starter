import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { useLayoutEffect, useState, type FormEvent } from 'react'
import { AppLogoMark } from '@/components/layout/app-logo'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { signUp } from '@/lib/auth-client'
import {
  authFieldErrors,
  authFlowCopy,
  authUi,
  LoginError,
  signupSchema,
  type AuthFieldErrors,
} from '@/lib/login'

export const Route = createFileRoute('/signup')({
  ssr: false,
  head: () => ({
    meta: [{ title: `${authUi.signup.title} - __PROJECT_NAME__` }],
  }),
  component: SignupPage,
})

function SignupPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldError, setFieldError] = useState<AuthFieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [pending, setPending] = useState(false)

  useLayoutEffect(() => {
    document.title = `${authUi.signup.title} - __PROJECT_NAME__`
  }, [])

  async function submitSignupForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = signupSchema.safeParse({ email, password, confirmPassword })
    if (!parsed.success) {
      setFieldError(authFieldErrors(parsed.error))
      setFormError(null)
      return
    }

    setFieldError({})
    setFormError(null)
    setPending(true)
    try {
      const result = await signUp(parsed.data.email, parsed.data.password)
      if (result.requiresConfirmation) {
        setSuccess(true)
      } else {
        await navigate({ href: '/' })
      }
    } catch (error) {
      if (error instanceof LoginError && error.kind === 'unknown') {
        setFormError(authFlowCopy.signupFailed)
      } else {
        setFormError(error instanceof Error ? error.message : authFlowCopy.signupFailed)
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthCard title={authUi.signup.title}>
      {success ? (
        <div
          role="status"
          className="mt-6 flex items-start gap-2.5 rounded-2xl border border-success/25 bg-success-soft px-4 py-3 text-sm font-medium text-success"
        >
          <CircleCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{authFlowCopy.signupSuccess}</p>
        </div>
      ) : (
        <form noValidate className="mt-6 flex flex-col gap-4" onSubmit={submitSignupForm}>
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive"
            >
              <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>{formError}</p>
            </div>
          ) : null}

          <FormField label={authUi.signup.email} htmlFor="email" required error={fieldError.email}>
            <Input
              id="email"
              name="email"
              type="email"
              value={email}
              autoComplete="email"
              required
              disabled={pending}
              onChange={(event) => setEmail(event.target.value)}
            />
          </FormField>

          <FormField
            label={authUi.signup.password}
            htmlFor="password"
            required
            error={fieldError.password}
          >
            <Input
              id="password"
              name="password"
              type="password"
              value={password}
              autoComplete="new-password"
              required
              disabled={pending}
              onChange={(event) => setPassword(event.target.value)}
            />
          </FormField>

          <FormField
            label={authUi.signup.confirmPassword}
            htmlFor="confirmPassword"
            required
            error={fieldError.confirmPassword}
          >
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              value={confirmPassword}
              autoComplete="new-password"
              required
              disabled={pending}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </FormField>

          <Button type="submit" size="lg" loading={pending} className="mt-1 w-full">
            {pending ? authUi.signup.pending : authUi.signup.submit}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {authUi.signup.haveAccount}{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          {authUi.signup.login}
        </Link>
      </p>
    </AuthCard>
  )
}

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-105 rounded-[28px] border border-border bg-card p-6 text-card-foreground sm:p-8">
        <div className="flex items-center gap-3">
          <AppLogoMark size="lg" />
          <p className="font-display text-base font-bold tracking-tight text-foreground">
            __PROJECT_NAME__
          </p>
        </div>
        <h1 className="mt-6 font-display text-2xl leading-tight font-extrabold tracking-[-0.03em] text-foreground sm:text-3xl">
          {title}
        </h1>
        {children}
      </section>
    </main>
  )
}
