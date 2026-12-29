import type { ReactNode } from 'react';
export const Prose = ({ title, lead, children }: { title: string; lead: string; children: ReactNode }) => <main className="wrap py-12 md:py-20"><article className="prose-qi"><h1>{title}</h1><p className="mt-5! text-lg text-soft">{lead}</p>{children}</article></main>;
