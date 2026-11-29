"use client";

import { Fragment, useMemo, useState } from "react";
import { CheckIcon, CopyIcon } from "@/components/Icons";
import { copyToClipboard } from "@/lib/clipboard";
import {
  highlightCodeLine,
  parseMarkdownBlocks,
  tokenizeInlineMarkdown
} from "@/lib/markdown";

function InlineText({ text }: { text: string }) {
  const tokens = useMemo(() => tokenizeInlineMarkdown(text), [text]);
  return (
    <>
      {tokens.map((token, idx) => {
        if (token.type === "strong") {
          return <strong key={idx}>{token.value}</strong>;
        }
        if (token.type === "em") {
          return <em key={idx}>{token.value}</em>;
        }
        if (token.type === "code") {
          return (
            <code className="md-inline-code" key={idx}>
              {token.value}
            </code>
          );
        }
        if (token.type === "link") {
          return (
            <a
              className="md-link"
              href={token.href}
              key={idx}
              rel="noopener noreferrer"
              target={token.href.startsWith("http") ? "_blank" : undefined}
            >
              {token.label}
            </a>
          );
        }
        return <Fragment key={idx}>{token.value}</Fragment>;
      })}
    </>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => code.split("\n"), [code]);

  async function handleCopy() {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  }

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="md-code-lang">{language || "code"}</span>
        <button
          className={copied ? "btn compact copied" : "btn compact ghost"}
          onClick={handleCopy}
          type="button"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span>{copied ? "Copied" : "Copy code"}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>
          {lines.map((line, lineIdx) => (
            <div className="md-code-line" key={lineIdx}>
              {highlightCodeLine(line).map((tok, tokIdx) => (
                <span className={`tok-${tok.type}`} key={tokIdx}>
                  {tok.value}
                </span>
              ))}
              {line.length === 0 ? "\n" : null}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

export function MarkdownContent({
  content,
  className = ""
}: {
  content: string;
  className?: string;
}) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div className={`md-root ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === "hr") {
          return <hr className="md-hr" key={index} />;
        }
        if (block.type === "heading") {
          const Tag = `h${block.level}` as "h1" | "h2" | "h3" | "h4";
          return (
            <Tag className={`md-h${block.level}`} key={index}>
              <InlineText text={block.text} />
            </Tag>
          );
        }
        if (block.type === "blockquote") {
          return (
            <blockquote className="md-quote" key={index}>
              <InlineText text={block.text} />
            </blockquote>
          );
        }
        if (block.type === "code") {
          return <CodeBlock code={block.code} key={index} language={block.language} />;
        }
        if (block.type === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag className="md-list" key={index}>
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>
                  <InlineText text={item} />
                </li>
              ))}
            </ListTag>
          );
        }
        if (block.type === "table") {
          return (
            <div className="md-table-wrap" key={index}>
              <table className="md-table">
                <thead>
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th key={hIdx}>
                        <InlineText text={header} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {block.headers.map((_, cIdx) => (
                        <td key={cIdx}>
                          <InlineText text={row[cIdx] ?? ""} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p className="md-p" key={index}>
            <InlineText text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
