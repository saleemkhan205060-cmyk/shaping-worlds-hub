import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep old bookmarks working without retaining the video management page.
export const Route = createFileRoute("/admin/videos")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/posts", statusCode: 301 });
  },
});
