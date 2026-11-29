'use client';
import { useEffect, useState } from 'react';
import { SearchBox, type SearchTools } from './SearchBox';
import type { LocationLabels } from './LocationPicker';
import type { Province } from '../../lib/api';

// Compact search in the sticky header, so search is one tap away on every page
// (product, category, account…), not only in the home hero. On the results
// page it is prefilled with the current query and place. On phones it fills
// the header row together with the location chip (UX-15).
export function HeaderSearch({
  placeholder,
  categories,
  tools,
  provinces,
  location,
}: {
  placeholder: string;
  categories: { slug: string; label: string }[];
  tools: SearchTools;
  provinces: Province[];
  location: LocationLabels;
}) {
  const [q, setQ] = useState('');
  const [prov, setProv] = useState('');
  useEffect(() => {
    if (window.location.pathname.startsWith('/pesquisa')) {
      const sp = new URLSearchParams(window.location.search);
      setQ(sp.get('q') ?? '');
      setProv(sp.get('province') ?? '');
    }
  }, []);
  return (
    <div className="wlhdr__search">
      <SearchBox
        key={`${q}|${prov}`}
        placeholder={placeholder}
        categories={categories}
        variant="header"
        initialQuery={q}
        tools={tools}
        provinces={provinces}
        districts={[]}
        location={location}
        initialProvince={prov}
      />
    </div>
  );
}
