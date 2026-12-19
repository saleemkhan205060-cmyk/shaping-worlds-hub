
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/articles")({
  component: ArticlesPage,
  head: () => ({
    meta: [
      { title: "VIP Life Guides and Articles" },
      {
        name: "description",
        content:
          "Helpful guides about VIP Life accounts, marriage profiles, online safety and social networking.",
      },
    ],
  }),
});

function ArticlesPage() {
  return (
    <main className="min-h-screen bg-[#003D25] px-4 py-8 text-white">
      <div className="mx-auto max-w-3xl">
        <Link to="/" className="text-[#7CFF3B] text-sm">
          ← Back to VIP Life
        </Link>

        <h1 className="mt-6 text-3xl font-extrabold">
          VIP Life Guides
        </h1>

        <p className="mt-3 text-white/80 leading-relaxed">
          Welcome to VIP Life Guides. Explore helpful information about
          creating your account, building your profile, connecting with
          people and staying safe online.
        </p>

        <article className="mt-8 space-y-8">
          <section>
            <h2 className="text-xl font-bold text-[#7CFF3B]">
              1. How to Create a VIP Life Account
            </h2>
            <p className="mt-2 leading-relaxed text-white/85">
              Creating a VIP Life account allows you to build your profile,
              share content and connect with other members. Open the VIP Life
              website, select the sign-up option and enter the requested
              information. Use an email address you can access and choose a
              secure password. Review your account details before completing
              registration. VIP Life is intended for adults aged 18 and above.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-[#7CFF3B]">
              2. How to Create a Marriage Profile
            </h2>
            <p className="mt-2 leading-relaxed text-white/85">
              A Marriage profile helps members share information about
              themselves and their partner preferences. Provide accurate
              details and choose a suitable profile photo. Keep your
              information respectful and honest. Avoid sharing private
              information publicly. Review your profile before submitting it.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-[#7CFF3B]">
              3. Tips for Finding Genuine Connections Online
            </h2>
            <p className="mt-2 leading-relaxed text-white/85">
              Building genuine connections takes time. Read profiles
              carefully, communicate respectfully and avoid making decisions
              based only on photographs. Be cautious if someone asks for
              money, financial information or personal documents. Take time
              to understand the person before sharing sensitive details.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-[#7CFF3B]">
              4. How to Stay Safe on Social Networking Apps
            </h2>
            <p className="mt-2 leading-relaxed text-white/85">
              Protect your account with a strong password and never share
              your login details. Think carefully before posting photos,
              videos or personal information. Do not open suspicious links
              or send money to people you do not know. Use available
              reporting and blocking features when you encounter suspicious
              behaviour.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-[#7CFF3B]">
              5. How to Share Photos and Videos on VIP Life
            </h2>
            <p className="mt-2 leading-relaxed text-white/85">
              VIP Life allows members to share photos and videos through its
              content features. Choose the appropriate upload option,
              select your media and add a clear caption. Before publishing,
              review your content and privacy choices. Only upload media
              that you have the right to share and that follows the
              platform's rules.
            </p>
          </section>
        </article>

        <footer className="mt-10 border-t border-[#19D66B]/40 pt-5 text-sm text-white/70">
          VIP Life — Connect • Share • Discover
        </footer>
      </div>
    </main>
  );
}
