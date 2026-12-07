import type { ReactNode } from 'react';
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) { return <input className="input" {...props}/>; }
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) { return <select className="input select" {...props}/>; }
