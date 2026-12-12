import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Layout } from "@/components/Layout";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, Search, Loader2 } from "lucide-react";

export const Route = createFileRoute("/all-users")({
  head: () => ({
    meta: [
      { title: "All Users | VIP Life" },
      { name: "description", content: "Discover VIP Life members and visit their profiles." },
      { property: "og:title", content: "All Users | VIP Life" },
      { property: "og:description", content: "Discover VIP Life members and visit their profiles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AllUsers,
});

type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

function AllUsers() {
  const [users, setUsers] = useState<Profile[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadUsers = async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .order("created_at", { ascending: false });

      if (!error) setUsers(data ?? []);
      else console.error("All users load error:", error);

      setLoading(false);
    };

    void loadUsers();
  }, []);

  const filteredUsers = users.filter((user) => {
    const name = user.display_name || user.username || "VIP Member";
    return `${name} ${user.username ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  return (
    <Layout>
      <div className="mb-4">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-white">
          <ArrowLeft className="h-6 w-6 text-white" /> Back
        </Link>
      </div>

      <div className="rounded-2xl border border-[#19D66B] bg-[#005A35] px-3 py-2">
        <h1 className="text-xl font-bold text-white">All Users</h1>
        <p className="mt-1 text-sm text-white/70">
          Discover VIP Life members
        </p>

        <div className="mt-4 flex items-center gap-2 rounded-xl bg-white px-3">
          <Search className="h-4 w-4 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users..."
            className="w-full py-3 text-sm text-slate-800 outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-[#057643]" />
        </div>
      ) : filteredUsers.length === 0 ? (
        <p className="py-12 text-center text-slate-500">
          No users found.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-3">
          {filteredUsers.map((person) => {
            const name =
              person.display_name || person.username || "VIP Member";

            return (
              <div
                key={person.id}
                className="rounded-2xl border border-[#19D66B]/50 bg-white p-3 text-center shadow-sm"
              >
                {person.avatar_url ? (
                  <img
                    src={person.avatar_url}
                    alt={name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="mx-auto h-14 w-14 shrink-0 rounded-full border-2 border-[#19D66B] object-cover"
                  />
                ) : (
                  <div className="mx-auto flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#005A35] text-xl font-bold text-white">
                    {name[0]?.toUpperCase()}
                  </div>
                )}

                <p className="mt-3 truncate text-sm font-bold text-slate-800">
                  {name}
                </p>

                {person.username && (
                  <p className="truncate text-xs text-slate-500">
                    @{person.username}
                  </p>
                )}

                <Link
                  to="/u/$id"
                  params={{ id: person.id }}
                  className="mt-2 block w-full whitespace-nowrap rounded-full bg-[#057643] px-1 py-1.5 text-[10px] leading-tight font-bold text-white hover:bg-[#003D25]"
                >
                  View Profile
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </Layout>
  );
}
