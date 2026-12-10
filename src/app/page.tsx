import { publicEnv } from "@/lib/public-env";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">{publicEnv.NEXT_PUBLIC_SITE_NAME}</h1>
      <p className="mt-4">Care That Comes to You.</p>
      <p className="mt-4">This site is being built. Booking is not open yet.</p>
    </main>
  );
}
