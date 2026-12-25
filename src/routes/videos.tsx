import { createFileRoute, redirect } from "@tanstack/react-router";

// VIP Life posts are photos and text only. The former Videos page permanently
// redirects to Home so old links and bookmarks keep working.
export const Route = createFileRoute("/videos")({
  beforeLoad: () => {
    throw redirect({ to: "/", statusCode: 301 });
  },
});
