export const signedIn: { userId: string | null } = { userId: null }

export function authMock<T extends object>(original: T): T {
  return {
    ...original,
    getAppSession: async () =>
      signedIn.userId
        ? {
            user: {
              id: signedIn.userId,
              name: 'Test Scientist',
              email: 'scientist@assistant-e2e.test',
            },
            session: { id: 'assistant-e2e-session' },
          }
        : null,
  }
}
