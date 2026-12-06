import type { CSSProperties } from 'react';
import { render } from '@react-email/render';
import { BASE_URL, META_TITLE } from '@/app/config';
import { AUTH_CODE_TTL_MINUTES } from '.';

const siteName = META_TITLE;
const logoUrl = BASE_URL?.startsWith('https://')
  ? new URL('/favicons/apple-touch-icon.png', BASE_URL).href
  : undefined;

const messages = {
  signup: {
    subject: `Verify your ${siteName} account`,
    title: 'Verify your account',
    instruction: 'Enter this code to finish creating your account.',
  },
  login: {
    subject: `Your ${siteName} sign-in code`,
    title: 'Verify your sign-in',
    instruction: 'Enter this code to finish signing in to your account.',
  },
  'password-reset': {
    subject: `Your ${siteName} password reset code`,
    title: 'Reset your password',
    instruction: 'Enter this code to continue resetting your password.',
  },
  'email-change': {
    subject: `Verify your new ${siteName} email address`,
    title: 'Verify your new email address',
    instruction: 'Enter this code to confirm this email address for your account.',
  },
};

export type VerificationPurpose = keyof typeof messages;

const expiry = `This code expires in ${AUTH_CODE_TTL_MINUTES} minutes.`;
const safety = 'If you did not request this code, you can ignore this email.';
const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
const displayFont = 'Roboto, "Helvetica Neue", Arial, sans-serif';
const copy: CSSProperties = { margin: 0, fontSize: 15, lineHeight: '24px', color: '#454545' };

const darkPalette = `
  .otp-canvas { background-color: #151515 !important; }
  .otp-ink { color: #f7f7f7 !important; }
  .otp-secondary { color: #c7c7c7 !important; }
`;

function VerificationEmail({ title, instruction, greeting, code }: {
  title: string, instruction: string, greeting: string, code: string
}) {
  return (
    <html lang="en" dir="ltr">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style>{`
          :root { color-scheme: light dark; supported-color-schemes: light dark; }
          @media (prefers-color-scheme: dark) {${darkPalette}}
          ${darkPalette.replace(/\.(otp-[a-z-]+) \{/g, '[data-ogsc] .$1 {')}
          @media only screen and (max-width: 400px) {
            .otp-edge { padding: 30px 20px !important; }
            .otp-heading { font-size: 29px !important; }
            .otp-number { font-size: 44px !important; }
          }
        `}</style>
        <title>{title}</title>
      </head>
      <body className="otp-canvas" style={{ margin: 0, backgroundColor: '#fafafa', fontFamily }}>
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}
          className="otp-canvas" style={{ backgroundColor: '#fafafa' }}>
          <tbody>
            <tr>
              <td className="otp-edge" align="center" style={{ padding: '46px 24px 48px' }}>
                <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}
                  style={{ maxWidth: 420, textAlign: 'center' }}>
                  <tbody>
                    <tr>
                      <td align="center">
                        {logoUrl && (
                          // The existing square favicon sits in a circular crop.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={logoUrl} alt="" width={52} height={52} style={{
                            display: 'block', margin: '0 auto 9px',
                            borderRadius: '50%', backgroundColor: '#ffffff',
                          }} />
                        )}
                        <p className="otp-ink" style={{
                          margin: 0, color: '#171717', fontSize: 16, fontWeight: 700,
                          letterSpacing: '0.12em', lineHeight: '23px', fontFamily: displayFont,
                        }}>{siteName}</p>
                      </td>
                    </tr>
                    <tr>
                      <td style={{ paddingTop: 33 }}>
                        <h1 className="otp-ink otp-heading" style={{
                          margin: '0 0 11px', color: '#171717', fontSize: 33, fontWeight: 600,
                          letterSpacing: '-0.02em', lineHeight: 1.16, fontFamily: displayFont,
                        }}>{title}</h1>
                        <p className="otp-secondary" style={{ ...copy, marginBottom: 3 }}>
                          {greeting}
                        </p>
                        <p className="otp-secondary" style={copy}>{instruction}</p>
                      </td>
                    </tr>
                    <tr>
                      <td style={{ paddingTop: 32 }}>
                        <p className="otp-secondary" style={{
                          ...copy, fontSize: 12, fontWeight: 650, lineHeight: '18px',
                        }}>Your verification code is</p>
                        <strong className="otp-ink otp-number" dir="ltr" style={{
                          display: 'block', marginTop: 3, color: '#171717',
                          fontFamily: displayFont, fontSize: 60, fontWeight: 500,
                          fontVariantNumeric: 'tabular-nums',
                          letterSpacing: '0.11em', lineHeight: 1.08, whiteSpace: 'nowrap',
                        }}>{code}</strong>
                        <p className="otp-secondary" style={{
                          ...copy, marginTop: 7, fontSize: 13, lineHeight: '20px',
                        }}>{expiry}</p>
                      </td>
                    </tr>
                    <tr>
                      <td style={{ paddingTop: 38 }}>
                        <p className="otp-secondary" style={{
                          ...copy, fontSize: 12, lineHeight: '19px',
                        }}>{safety} Keep this code private.</p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

export async function buildVerificationEmail({ purpose, name, code }: {
  purpose: VerificationPurpose, name: string, code: string
}) {
  const { subject, title, instruction } = messages[purpose];
  const greeting = `Hello ${name.trim() || 'there'},`;
  const text = [
    `Your verification code is ${code}.`, expiry, '',
    greeting, '', instruction, '', `${safety} Keep this code private.`,
  ].join('\n');
  const html = await render(<VerificationEmail {...{ title, instruction, greeting, code }} />);
  return { subject: `${subject} — ${code}`, text, html };
}
