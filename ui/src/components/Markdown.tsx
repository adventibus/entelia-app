// Text of a model or a file. Raw HTML stays text, links have safe schemes and open outside, and an
// image is a link too: loading it would tell another server what is read here.
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeUrl } from "../lib/prompts";

export function ExternalLink({ href, children, className }: { href: string | undefined; children: React.ReactNode; className?: string }) {
  const url = href ? safeUrl(href) : null;
  if (!url) return <span className={className}>{children}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={url} className={className}>
      {children}
    </a>
  );
}

const components: Components = {
  a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  img: ({ src, alt }) => <ExternalLink href={typeof src === "string" ? src : undefined}>{alt || "Image"}</ExternalLink>,
  table: ({ children }) => (
    <div className="md-scroll" tabIndex={0} role="group" aria-label="Table">
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => (
    <pre className="md-scroll" tabIndex={0}>
      {children}
    </pre>
  ),
  input: ({ checked }) => <span aria-label={checked ? "done" : "not done"}>{checked ? "☑" : "☐"}</span>,
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md selectable">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
