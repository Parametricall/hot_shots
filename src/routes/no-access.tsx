import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getSessionAccess } from "~/features/auth/api/session";
import { NoAccessPage } from "~/features/auth/pages/no-access";
import { IS_DEMO } from "~/lib/demo";

const getAccessStatus = createServerFn({ method: "GET" }).handler(async () => {
  const access = await getSessionAccess();
  return typeof access === "string" ? access : "signed-in";
});

export const Route = createFileRoute("/no-access")({
  head: () => ({ meta: [{ title: "Not invited | Hot Shots" }] }),
  // Only for someone signed in without this site: anyone else goes where they belong.
  beforeLoad: async () => {
    if (IS_DEMO) throw redirect({ to: "/afl-tipping" });
    const status = await getAccessStatus();
    if (status === "signed-out") throw redirect({ to: "/sign-in" });
    if (status === "signed-in") throw redirect({ to: "/afl-tipping" });
  },
  component: NoAccessPage,
});
