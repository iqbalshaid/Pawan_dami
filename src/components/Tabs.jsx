import React from 'react';

/**
 * Tab bar with a count on each tab.
 *   <Tabs value={key} onChange={setKey} tabs={[{ key, label, count }]} />
 */
export default function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.key} className={t.key === value ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}{t.count != null && <i>{t.count}</i>}
        </button>
      ))}
    </div>
  );
}
