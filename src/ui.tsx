import { useEffect, useState } from 'react'

const FS_KEY = 'amc8.fontsize'
export type Size = 's' | 'm' | 'l'

export function useFontSize(): [Size, (s: Size) => void] {
  const [size, set] = useState<Size>(() => (localStorage.getItem(FS_KEY) as Size) || 'm')
  useEffect(() => {
    document.documentElement.dataset.fs = size
    localStorage.setItem(FS_KEY, size)
  }, [size])
  return [size, set]
}

export function FontSize({ size, onChange }: { size: Size; onChange: (s: Size) => void }) {
  return (
    <div className="fs" role="group" aria-label="Text size">
      {(['s', 'm', 'l'] as Size[]).map((x) => (
        <button key={x} className={size === x ? 'on' : ''} onClick={() => onChange(x)} aria-label={`Text size ${x}`}>
          <span style={{ fontSize: x === 's' ? '.8rem' : x === 'm' ? '1rem' : '1.25rem' }}>A</span>
        </button>
      ))}
    </div>
  )
}

export function Center({ children }: { children: React.ReactNode }) {
  const [size, setSize] = useFontSize()
  return (
    <main className="center">
      <div className="fs-top"><FontSize size={size} onChange={setSize} /></div>
      {children}
    </main>
  )
}

export function Modal(p: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="backdrop" onClick={p.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{p.title}</h2>
        {p.children}
      </div>
    </div>
  )
}

