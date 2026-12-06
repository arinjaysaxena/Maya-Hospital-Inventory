import { Boxes, ClipboardList, FileBarChart, Receipt, Settings, Truck } from "lucide-react";
import { StatusPill } from "@/components/status-pill";

const modules = [
  { icon: Receipt, name: "Billing", key: "F2", phase: 1 },
  { icon: Truck, name: "Purchase entry", key: null, phase: 1 },
  { icon: Boxes, name: "Stock & expiry", key: null, phase: 1 },
  { icon: FileBarChart, name: "Reports & registers", key: null, phase: 1 },
  { icon: ClipboardList, name: "Package tabs", key: null, phase: 2 },
  { icon: Settings, name: "Admin", key: null, phase: 1 },
];

export default function Home() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex items-center justify-between bg-royal px-6 py-3 text-white">
        <div>
          <p className="text-lg font-bold leading-tight">Maya Hospital Pharmacy</p>
          <p className="text-sm text-royal-50">Pharmacy &amp; Inventory</p>
        </div>
        <StatusPill />
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        <div className="mb-6 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm">
          Setup in progress. No medicine, stock or sales data is connected yet. Each screen shows
          &ldquo;awaiting configuration&rdquo; until the database is linked.
        </div>

        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {modules.map(({ icon: Icon, name, key, phase }) => (
            <li key={name} className="rounded-lg border border-line bg-white p-5">
              <div className="flex items-center justify-between">
                <Icon className="text-royal" size={28} aria-hidden />
                {key && (
                  <kbd className="rounded border border-line px-2 py-0.5 font-mono text-xs text-muted">
                    {key}
                  </kbd>
                )}
              </div>
              <p className="mt-3 font-semibold">{name}</p>
              <p className="text-sm text-muted">Phase {phase} · not built yet</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
