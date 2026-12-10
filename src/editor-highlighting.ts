import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

export const editorHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.meta, color: "var(--syntax-meta)" },
    { tag: tags.link, textDecoration: "underline" },
    { tag: tags.heading, textDecoration: "underline", fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: [tags.keyword, tags.tagName], color: "var(--syntax-keyword)" },
    {
      tag: [
        tags.atom,
        tags.bool,
        tags.url,
        tags.contentSeparator,
        tags.labelName,
      ],
      color: "var(--syntax-atom)",
    },
    { tag: [tags.literal, tags.inserted], color: "var(--syntax-literal)" },
    { tag: [tags.string, tags.deleted], color: "var(--syntax-string)" },
    {
      tag: [tags.regexp, tags.escape, tags.special(tags.string)],
      color: "var(--syntax-escape)",
    },
    {
      tag: [tags.definition(tags.variableName), tags.local(tags.variableName)],
      color: "var(--syntax-variable)",
    },
    {
      tag: [tags.typeName, tags.namespace, tags.className],
      color: "var(--syntax-type)",
    },
    {
      tag: [
        tags.attributeName,
        tags.definition(tags.propertyName),
        tags.special(tags.variableName),
        tags.macroName,
      ],
      color: "var(--syntax-property)",
    },
    { tag: tags.comment, color: "var(--syntax-comment)" },
    { tag: tags.invalid, color: "var(--error)" },
  ]),
);
