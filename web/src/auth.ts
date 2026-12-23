import "server-only";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { store } from "@/lib/store";

/** NODE_ENV is fixed at build time, so a production build drops the demo provider entirely. */
export const demoLoginEnabled = process.env.NODE_ENV !== "production" && process.env.DEMO_LOGIN === "true";
export const ssoEnabled = !!process.env.AUTH_GOOGLE_ID && !!process.env.AUTH_GOOGLE_SECRET;
const domain = (process.env.AUTH_ALLOWED_DOMAIN || "nitt.edu").toLowerCase();

const findActive = async (email: string) => (await store.user.find({ email: email.toLowerCase(), active: true }, { limit: 1 }))[0];

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    // TODO(confirm): Google Workspace SSO restricted to nitt.edu
    ...(ssoEnabled ? [Google({ authorization: { params: { hd: domain, prompt: "select_account" } } })] : []),
    ...(demoLoginEnabled
      ? [Credentials({ id: "demo", name: "Demo user", credentials: { email: {} }, authorize: async ({ email }) => {
          const user = typeof email === "string" ? await findActive(email) : undefined;
          return user ? { id: user.id, email: user.email, name: user.name } : null;
        } })]
      : []),
  ],
  callbacks: {
    async signIn({ account, profile, user }) {
      if (account?.provider === "demo") return demoLoginEnabled;
      const email = (profile?.email ?? user.email ?? "").toLowerCase();
      if (!profile?.email_verified || !email.endsWith(`@${domain}`)) return false;
      return !!(await findActive(email));
    },
    async jwt({ token, user }) {
      // Only the id goes in the cookie. Roles are read from the store on every request.
      if (user?.email) token.uid = (await findActive(user.email))?.id;
      return token;
    },
    session({ session, token }) {
      session.user.id = typeof token.uid === "string" ? token.uid : "";
      return session;
    },
  },
});
