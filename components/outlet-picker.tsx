'use client';

import { useMemo, useState } from 'react';
import { Search, Star } from 'lucide-react';

export interface OutletOpt {
  id: string;
  name: string;
  isTop: boolean;
  prospect?: boolean;
  /** Channel as the Sales Dashboard names it (DMA channel; GT / MT for demo outlets). */
  channel: string;
  regionId: string;
  salesmanId: string;
  salesman: string;
}

const ALL = '';

/**
 * Outlet chooser as buttons, scoped to the assigned region first (Go-to-Market). TM sees region tabs;
 * a BRM only gets its own region's outlets. Then a channel filter (Sales Dashboard channels), then the outlets
 * themselves with their channel. TOP outlets come first.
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
  const [channel, setChannel] = useState(ALL);
  const [q, setQ] = useState('');

  const inRegion = useMemo(() => outlets.filter((o) => present.length <= 1 || o.regionId === region), [outlets, region, present.length]);
  const channels = useMemo(() => {
    const count = new Map<string, number>();
    for (const o of inRegion) count.set(o.channel, (count.get(o.channel) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [inRegion]);
  const activeChannel = channels.some(([c]) => c === channel) ? channel : ALL;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inRegion
      .filter((o) => (activeChannel === ALL || o.channel === activeChannel) && (!needle || o.name.toLowerCase().includes(needle) || o.salesman.toLowerCase().includes(needle)))
      .sort((a, b) => Number(b.isTop) - Number(a.isTop) || Number(a.prospect) - Number(b.prospect) || a.name.localeCompare(b.name));
  }, [inRegion, activeChannel, q]);

  return <div className="outlet-picker">
    {present.length > 1 && <div className="chips region-tabs" role="tablist" aria-label="Region">
      {present.map((r) => <button key={r.id} type="button" role="tab" className="chip soft" aria-selected={region === r.id} aria-pressed={region === r.id} onClick={() => { setRegion(r.id); setChannel(ALL); }}>
        {r.name}<small>{outlets.filter((o) => o.regionId === r.id).length}</small>
      </button>)}
    </div>}
    {channels.length > 0 && <>
      <span className="picker-label">Channel</span>
      <div className="chips region-tabs" role="tablist" aria-label="Channel">
        <button type="button" role="tab" className="chip soft" aria-selected={activeChannel === ALL} aria-pressed={activeChannel === ALL} onClick={() => setChannel(ALL)}>
          Semua channel<small>{inRegion.length}</small>
        </button>
        {channels.map(([c, n]) => <button key={c} type="button" role="tab" className="chip soft" aria-selected={activeChannel === c} aria-pressed={activeChannel === c} onClick={() => setChannel(c)}>
          {c}<small>{n}</small>
        </button>)}
      </div>
    </>}
    <label className="search-box"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari outlet / salesman" aria-label="Cari outlet" /></label>
    <div className="outlet-grid" role="listbox" aria-label="Outlet">
      {list.slice(0, limit).map((o) => <button key={o.id} type="button" role="option" aria-selected={value === o.id} className={`outlet-btn ${value === o.id ? 'on' : ''}`} onClick={() => onChange(value === o.id ? '' : o.id)}>
        <strong>{o.isTop && <Star size={11} fill="#e69c27" color="#e69c27" />}{o.name}</strong>
        <small><span className="outlet-ch">{o.channel}</span> · {o.salesman}{o.prospect ? ' · prospek' : ''}</small>
      </button>)}
      {!list.length && <p className="empty" style={{ gridColumn: '1 / -1' }}>Tidak ada outlet.</p>}
    </div>
    {list.length > limit && <p className="panel-note" style={{ marginTop: 6 }}>{list.length - limit} outlet lain — ketik untuk mencari.</p>}
  </div>;
}
