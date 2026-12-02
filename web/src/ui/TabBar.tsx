import { NavLink } from 'react-router-dom';

export interface Tab {
  to: string;
  label: string;
  end?: boolean;
}

/** Fixed bottom navigation clearing the iOS home indicator. */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-pink-100 bg-bg/95 backdrop-blur"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex max-w-lg">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `flex min-h-[56px] flex-1 items-center justify-center px-2 text-sm font-medium ${
                isActive ? 'text-pink-700' : 'text-muted'
              }`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
