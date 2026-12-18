"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

interface MarkdownRendererProps {
  content: string;
  highlightSection?: string;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

export function MarkdownRenderer({
  content,
  highlightSection,
}: MarkdownRendererProps) {
  return (
    <div className="lynx-markdown space-y-2.5 text-sm leading-relaxed text-zinc-200">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          h1: ({ children }) => (
            <h1 className="border-b border-borderSubtle pb-1.5 text-base font-bold text-white">
              {children}
            </h1>
          ),
          h2: ({ children }) => {
            const text = extractText(children);
            const isHighlighted =
              Boolean(highlightSection) &&
              text.toLowerCase().includes((highlightSection ?? "").toLowerCase());
            return (
              <h2
                className={`mt-4 text-sm font-semibold ${
                  isHighlighted
                    ? "rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-cyan-200"
                    : "text-white"
                }`}
              >
                {children}
              </h2>
            );
          },
          h3: ({ children }) => (
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-zinc-100">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-semibold text-white">{children}</strong>
          ),
          em: ({ children }) => (
            <em className="italic text-zinc-300">{children}</em>
          ),
          ul: ({ children }) => (
            <ul className="list-disc space-y-1 pl-5 text-zinc-200">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal space-y-1 pl-5 text-zinc-200">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {children}
            </blockquote>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (isBlock) {
              return (
                <code className="block overflow-x-auto rounded-lg border border-borderSubtle bg-canvas p-3 font-mono text-xs text-cyan-200">
                  {children}
                </code>
              );
            }
            return (
              <code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-cyan-300">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <pre className="my-2">{children}</pre>,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-lg border border-borderSubtle">
              <table className="w-full border-collapse text-left text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-canvas text-zinc-300">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-borderSubtle px-3 py-2 font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-borderSubtle/60 px-3 py-2 text-zinc-300">
              {children}
            </td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-200"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
