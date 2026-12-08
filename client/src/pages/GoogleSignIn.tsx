import { useMutation } from '@tanstack/react-query';
import { api, useData } from '../lib';
import { Msg } from '../ui';

const messages: Record<string, string> = {
  retry: 'Google sign-in could not be verified. Please start again.',
  cancelled: 'Google sign-in was cancelled. You can try again or use email.',
  existing:
    'A STELLO account already uses this email. Use its original sign-in method. Accounts are not automatically linked.',
  email:
    'For this email address, use STELLO email signup or sign in with a Gmail or Google Workspace account.',
  unavailable:
    'Google sign-in is unavailable for this account. Use your original sign-in method or contact the studio operator.',
};

export function GoogleSignIn() {
  const providers = useData<{ google: boolean }>('/auth/providers');
  const start = useMutation({
    mutationFn: async () => {
      const { url } = await api<{ url: string }>('/auth/google/start', 'POST');
      window.location.assign(url);
    },
  });
  const message = messages[new URLSearchParams(window.location.search).get('google') ?? ''];
  return (
    <>
      {typeof message === 'string' && (
        <p className="message bad" role="alert">
          {message}
        </p>
      )}
      {providers.data?.google && (
        <div className="google-auth">
          <button
            type="button"
            className="secondary"
            disabled={start.isPending}
            onClick={() => start.mutate()}
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
              <path
                fill="#4285F4"
                d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.702-1.567 2.684-3.874 2.684-6.614Z"
              />
              <path
                fill="#34A853"
                d="M9 18c2.43 0 4.467-.806 5.956-2.181l-2.909-2.258c-.806.54-1.837.859-3.047.859-2.344 0-4.328-1.583-5.036-3.71H.957v2.332A9 9 0 0 0 9 18Z"
              />
              <path
                fill="#FBBC05"
                d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
              />
              <path
                fill="#EA4335"
                d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.581-2.581C13.463.891 11.426 0 9 0A9 9 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
              />
            </svg>
            {start.isPending ? 'Opening Google…' : 'Continue with Google'}
          </button>
          <Msg error={start.error} />
          <small>or use your email and password</small>
        </div>
      )}
    </>
  );
}
