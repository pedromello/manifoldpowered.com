# Manifold Desktop Google sign-in (MAN-31)

The native app binds an ephemeral listener on IPv4 loopback before opening the
system browser. The attempt lasts at most five minutes. Generate independent
32-byte random values for `state` and `verifier`, encoded as unpadded base64url.
The challenge is the unpadded base64url SHA-256 digest of the ASCII verifier.

1. Open `/desktop/google?state=…&challenge=…&port=…` on the configured site.
   Only a decimal port in 1024–65535 is accepted. The browser asks the user
   to continue, keeps the request in tab storage for the provider round trip
   and checks the returned nonce. It uses the existing Google login and
   explicit account-linking OTP. Desktop mode omits web session cookies.
2. The verified Google exchange with a `desktop` object containing `state`
   and `challenge` returns a one-time code instead of starting a browser
   session. The browser navigates to `http://127.0.0.1:{port}/callback`
   with the original state and either `code` or `error=access_denied`.
   Only the initiating app should know the verifier. Never log callback URLs.
3. Check the state and exchange the code within 60 seconds via JSON
   `POST /api/v1/sessions/google/desktop` with `code`, `state` and `verifier`.
   The database consumes the proof atomically. The server rechecks current
   account permissions and returns the same 201 response and session cookie
   as OTP login. Malformed requests return 400, unavailable proofs 401 and
   inaccessible accounts 403. Restart sign-in after a failed exchange.

Apply the additive grant migration before enabling the native client. To
validate in isolation, exercise first sign-in, existing linked accounts,
OTP linking, cancellation, expiry, sign-out and account switching in a
packaged Windows build. Check library ownership and permissions after each
sign-in. Keep email login available throughout.
