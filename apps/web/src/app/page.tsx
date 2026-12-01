import { HealthStatus } from "@/features/health/health-status";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <HealthStatus />
    </main>
  );
}
