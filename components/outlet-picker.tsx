'use client';

import { useMemo, useState } from 'react';
import { Search, Star } from 'lucide-react';

export interface OutletOpt {
  id: string;
  name: string;
  isTop: boolean;
  prospect?: boolean;
  regionId: string;
  salesmanId: string;
  salesman: string;
}

/**
 * Outlet chooser as buttons, scoped to the assigned region first (Go-to-Market). TM sees region tabs;
 * a BRM only gets its own region's outlets. TOP outlets come first.
 */
export function OutletPicker({ outlets, regions, value, onChange, defaultRegion, limit = 48 }: {
  outlets: OutletOpt[];
  regions: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
  defaultRegion?: string;
  limit?: number;
}) {
  const present = regions.filter((r) => outlets.some((o) => o.regionId === r.id));
  const selected = outlets.find((o) => o.id === value);
  const [region, setRegion] = useState(selected?.regionId ?? defaultRegion ?? present[0]?.id ?? '');
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return outlets
      .filter((o) => (present.length <= 1 || o.regionId === region) && (!needle || o.name.toLowerCase().includes(needle) || o.salesman.toLowerCase().includes(needle)))
      .sort((a, b) => Number(b.isTop) - Number(a.isTop) || Number(a.prospect) - Number(b.prospect) || a.name.localeCompare(b.name));
  }, [outlets, region, q, present.length]);

  return <div className="outlet-picker">
    {present.length > 1 && <div className="chips region-tabs" role="tablist" aria-label="Region">
      {present.map((r) => <button key={r.id} type="button" role="tab" className="chip soft" aria-selected={region === r.id} aria-pressed={region === r.id} onClick={() => setRegion(r.id)}>
        {r.name}<small>{outlets.filter((o) => o.regionId === r.id).length}</small>
      </button>)}
    </div>}
    <label className="search-box"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari outlet / salesman" aria-label="Cari outlet" /></label>
    <div className="outlet-grid" role="listbox" aria-label="Outlet">
      {list.slice(0, limit).map((o) => <button key={o.id} type="button" role="option" aria-selected={value === o.id} className={`outlet-btn ${value === o.id ? 'on' : ''}`} onClick={() => onChange(value === o.id ? '' : o.id)}>
        <strong>{o.isTop && <Star size={11} fill="#e69c27" color="#e69c27" />}{o.name}</strong>
        <small>{o.salesman}{o.prospect ? ' · prospek' : ''}</small>
      </button>)}
      {!list.length && <p className="empty" style={{ gridColumn: '1 / -1' }}>Tidak ada outlet.</p>}
    </div>
    {list.length > limit && <p className="panel-note" style={{ marginTop: 6 }}>{list.length - limit} outlet lain — ketik untuk mencari.</p>}
  </div>;
}
