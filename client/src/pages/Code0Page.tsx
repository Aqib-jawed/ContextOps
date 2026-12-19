import ReactMarkdown from 'react-markdown';
import code0LogMarkdown from '../../../docs/CODE0_LOG.md?raw';
import { Card } from '../components/ui/Card';
import { usePageTitle } from '../hooks/use-page-title';

export function Code0Page() {
  usePageTitle('Built with Code0');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">Built with Code0</h1>
        <p className="mt-1 text-sm text-muted">
          Rendered directly from <code className="font-mono text-xs">docs/CODE0_LOG.md</code>.
        </p>
      </div>

      <Card className="p-6 sm:p-8">
        <article className="space-y-4 text-sm leading-relaxed text-slate-200">
          <ReactMarkdown
            components={{
              h1: ({ children }) => (
                <h2 className="border-b border-border pb-2 text-xl font-semibold text-text">
                  {children}
                </h2>
              ),
              h2: ({ children }) => (
                <h3 className="pt-2 text-lg font-semibold text-text">{children}</h3>
              ),
              h3: ({ children }) => (
                <h4 className="pt-1 text-base font-semibold text-text">{children}</h4>
              ),
              p: ({ children }) => <p className="text-sm text-slate-300">{children}</p>,
              ul: ({ children }) => (
                <ul className="list-disc space-y-1.5 pl-5 text-slate-300">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal space-y-1.5 pl-5 text-slate-300">{children}</ol>
              ),
              li: ({ children }) => <li className="text-sm text-slate-300">{children}</li>,
              strong: ({ children }) => (
                <strong className="font-semibold text-text">{children}</strong>
              ),
              code: ({ children }) => (
                <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-sky-300">
                  {children}
                </code>
              ),
              hr: () => <hr className="my-4 border-border" />,
              a: ({ href, children }) => (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 underline-offset-4 hover:underline"
                >
                  {children}
                </a>
              ),
            }}
          >
            {code0LogMarkdown}
          </ReactMarkdown>
        </article>
      </Card>
    </div>
  );
}
