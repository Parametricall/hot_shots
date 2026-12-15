import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { signOut } from "~/features/auth/api/session";

/**
 * For someone signed in to the Identity project whose account doesn't list this site (plan 018).
 * Signing out is the way forward: they may have used another Google account than the one they
 * were invited with. A full page load to /sign-in, so no cached query outlives the session.
 */
export function NoAccessPage() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
    } finally {
      queryClient.clear();
      window.localStorage.removeItem("REACT_QUERY_OFFLINE_CACHE");
      window.location.assign("/sign-in");
    }
  };

  return (
    <div
      className="min-h-dvh flex flex-col justify-center items-center w-full gap-6 p-4"
      data-app-ready
    >
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Not invited to Hot Shots</CardTitle>
          <CardDescription>
            You&apos;re signed in, but this account isn&apos;t invited to Hot Shots. Ask the person
            who runs it to add you, or sign out and use the account you were invited with.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button size="lg" className="w-full" onClick={handleSignOut} disabled={busy}>
            {busy ? "Signing out..." : "Sign out"}
          </Button>
        </CardContent>
      </Card>
      <a href="/privacy" className="text-xs text-muted-foreground underline underline-offset-4">
        Privacy
      </a>
    </div>
  );
}
