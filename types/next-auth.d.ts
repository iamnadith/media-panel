declare module 'next-auth' {
  interface User {
    id?: string
    role?: string
    twoFactorPending?: boolean
  }

  interface Session {
    user?: {
      id?: string
      role?: string
      twoFactorPending?: boolean
      name?: string | null
      email?: string | null
      image?: string | null
    }
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string
    role?: string
    twoFactorPending?: boolean
    loginVerificationNonce?: string
  }
}

export {};
