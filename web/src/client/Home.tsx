import { useNavigate } from 'react-router-dom';
import { Button } from '../ui/Button';
import { DemoBanner } from '../ui/DemoBanner';
import { Page } from './layout';

export function Home() {
  const navigate = useNavigate();
  return (
    <Page>
      <div className="-mx-4">
        <DemoBanner />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
        <div className="mb-8 h-px w-16 bg-pink-300" aria-hidden />
        <h1
          className="font-serif text-[42px] font-normal leading-none tracking-[0.3em] text-pink-700"
          style={{ marginRight: '-0.3em' }}
        >
          ELECTRO
        </h1>
        <p className="mt-4 text-base text-ink">Электроэпиляция · Москва</p>
        <div className="mt-8 h-px w-16 bg-pink-300" aria-hidden />
        <p className="mt-8 flex items-center gap-2 text-sm text-muted">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <circle cx="12" cy="9.5" r="2.5" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          Земляной вал, 36с2
        </p>
      </div>
      <div className="flex flex-col gap-3" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <Button full onClick={() => navigate('/book')}>
          Записаться
        </Button>
        <Button full variant="secondary" onClick={() => navigate('/my')}>
          Мои записи
        </Button>
      </div>
    </Page>
  );
}
