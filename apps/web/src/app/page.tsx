import { OperationsOverview } from "@/features/demo/demo-views";
import { HealthStatus } from "@/features/health/health-status";

export default function HomePage() {
  return (
    <main className="page-frame">
      <div>
        <h1>Operations</h1>
        <p className="page-lead">Database status for this environment.</p>
      </div>
      <OperationsOverview />
      <HealthStatus />
    </main>
  );
}
