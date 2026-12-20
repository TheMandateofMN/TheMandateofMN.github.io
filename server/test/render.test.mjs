import assert from "node:assert/strict";
import { test } from "node:test";
import { diagrams, editable, excerpt, firstSentence, references, renderNote, renderPost, taggedIn, titledIn, typeset, useLookup } from "../src/render.mjs";

test("plain text keeps its paragraphs and line breaks", () => {
  assert.equal(renderPost("one\ntwo\n\nthree"), "<p>one<br>two</p>\n<p>three</p>\n");
});

test("headings in a post start below the page's own title", () => {
  assert.match(renderPost("# Top\n\n## Next"), /<h2>Top<\/h2>\s*<h3>Next<\/h3>/);
});

test("raw HTML in a post is shown, never run", () => {
  const html = renderPost(
    '<script>alert(1)</script>\n\nInline <b onclick="alert(1)">x</b> <img src=x onerror=alert(1)>\n\n<style>body{display:none}</style>'
  );
  assert.doesNotMatch(html, /<(script|b |img|style)/i);
  assert.match(html, /&lt;script&gt;/);
});

test("links go to http, https, mailto or this site, and nowhere else", () => {
  const html = renderPost(
    [
      "[a](javascript:alert(1))",
      "[b](JaVaScRiPt:alert(1))",
      "[c](data:text/html,x)",
      "[d](//evil.example)",
      "[e](https://ok.example/?a=1&b=2)",
      "[f](/p/2)",
      "[g](mailto:a@b.example)",
    ].join(" ")
  );
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ["https://ok.example/?a=1&amp;b=2", "/p/2", "mailto:a@b.example"]);
});

test("a link's address cannot break out of its attribute", () => {
  const html = renderPost('[x](https://ok.example/"onmouseover="alert(1))');
  assert.doesNotMatch(html, /"onmouseover=/);
});

test("images load over http(s) only", () => {
  assert.match(renderPost("![a tree](https://img.example/t.png)"), /<img src="https:\/\/img\.example\/t\.png" alt="a tree"/);
  assert.doesNotMatch(renderPost("![x](javascript:alert(1)) ![y](data:image/svg+xml,boo)"), /<img/);
});

test("only an article that opens on a capital gets an illuminated initial", () => {
  assert.match(
    renderPost("Gardens are made.", { initial: true }),
    /^<p class="opens"><span class="initial" data-letter="G">G<\/span>ardens/
  );
  // the initials fonts have only some of the alphabet; the rest open on a plain versal
  assert.match(
    renderPost("Before there were feeds.", { initial: true }),
    /^<p class="opens"><span class="versal">B<\/span>efore/
  );
  assert.doesNotMatch(renderPost("gardens", { initial: true }), /initial|versal/);
  assert.doesNotMatch(renderPost("## Heading first\n\nThen text", { initial: true }), /initial/);
  assert.doesNotMatch(renderPost("Gardens are made."), /initial/);
});

test("a heading that ends in {.dropcap} has its section open on a drop capital", () => {
  assert.equal(
    renderPost("## Of Gardens {.dropcap}\n\nFirstly, they are made.\n\nThen kept."),
    '<h3>Of Gardens</h3>\n<p class="opens opens--section"><span class="dropcap">F</span>irstly, they are made.</p>\n<p>Then kept.</p>\n'
  );
  // a picture or a diagram may stand between the heading and the paragraph
  const pictured = renderPost(
    "## Of *Gardens* {.dropcap}\n\n![a tree](/media/tree.png#w=40)\n\n```tikz A circle.\n\\draw (0,0) circle (1);\n```\n\nSecondly, kept."
  );
  assert.match(pictured, /^<h3>Of <em>Gardens<\/em><\/h3>\n<figure class="figure">/);
  assert.match(pictured, /<\/figure>\n<p class="opens opens--section"><span class="dropcap">S<\/span>econdly, kept\.<\/p>\n$/);
  assert.equal(pictured.match(/<figure/g).length, 2);
  // only the section that asked, and only its first paragraph
  const two = renderPost("## One {.dropcap}\n\nAlpha.\n\nBeta.\n\n## Two\n\nGamma.\n\n### Three {.dropcap}\n\nDelta.");
  assert.equal(two.match(/class="dropcap"/g).length, 2);
  assert.match(two, /<span class="dropcap">A<\/span>lpha\./);
  assert.match(two, /<p>Beta\.<\/p>/);
  assert.match(two, /<h3>Two<\/h3>\n<p>Gamma\.<\/p>/);
  assert.match(two, /<h4>Three<\/h4>\n<p class="opens opens--section"><span class="dropcap">D<\/span>elta\./);
  // where there is no capital letter to enlarge, the section opens as any other, and nothing of the asking is left
  for (const plainly of [
    "## One {.dropcap}\n\nsmall letters first.",
    "## One {.dropcap}\n\n*Slanted* first.",
    "## One {.dropcap}\n\n- a list\n\nThen text.",
    "## One {.dropcap}\n\n## Two\n\nText.",
    "## One {.dropcap}",
  ]) {
    const html = renderPost(plainly);
    assert.doesNotMatch(html, /dropcap|data-opens|opens/, plainly);
    assert.match(html, /^<h3>One<\/h3>\n/, plainly);
  }
  // it is asked at the end of a heading and nowhere else
  assert.match(renderPost("## {.dropcap} One\n\nText."), /^<h3>\{\.dropcap\} One<\/h3>\n<p>Text\.<\/p>/);
  assert.match(renderPost("A line {.dropcap}\n\nText."), /^<p>A line \{\.dropcap\}<\/p>\n<p>Text\.<\/p>/);
  // the capital a piece opens on is another matter, and the two do not meet
  assert.match(
    renderPost("Gardens.\n\n## One {.dropcap}\n\nAlpha.", { initial: true }),
    /^<p class="opens"><span class="initial" data-letter="G">G<\/span>ardens\.<\/p>\n<h3>One<\/h3>\n<p class="opens opens--section"><span class="dropcap">A<\/span>lpha\./
  );
});

test("a heading that ends in {.unseen} is kept for the contents and not shown", () => {
  assert.equal(renderPost("One.\n\n# The Sharer {.unseen}\n\nTwo."), '<p>One.</p>\n<h2 class="unseen">The Sharer</h2>\n<p>Two.</p>\n');
  // with a drop capital as well, said in either order
  for (const asked of ["{.unseen .dropcap}", "{.dropcap .unseen}", "{ .unseen  .dropcap }"])
    assert.equal(
      renderPost(`## Of Gardens ${asked}\n\nFirstly, they are made.`),
      '<h3 class="unseen">Of Gardens</h3>\n<p class="opens opens--section"><span class="dropcap">F</span>irstly, they are made.</p>\n',
      asked
    );
  // its words are no part of what the text says, where only the words are wanted; and it is as it was typed where it is edited
  assert.equal(excerpt("One.\n\n# The Sharer {.unseen}\n\nTwo."), "One. Two.");
  assert.equal(editable("# The Sharer {.unseen}\n\nTwo.").blocks[0].html, "<h2>The Sharer {.unseen}</h2>\n");
  // anything else in braces is only what was typed
  assert.equal(renderPost("# Sets {.hidden}"), "<h2>Sets {.hidden}</h2>\n");
  assert.equal(renderPost("# {.unseen} first"), "<h2>{.unseen} first</h2>\n");
});

test("a heading that ends in {.title} is the text's own title, set large", () => {
  assert.equal(renderPost("# Of Gardens {.title}\n\nThey are made."), '<h2 class="title">Of Gardens</h2>\n<p>They are made.</p>\n');
  assert.ok(titledIn("\n# Of Gardens {.title}\n\nThey are made."));
  // only at the head of the text, and only where that is what is asked
  assert.ok(!titledIn("They are made.\n\n# Of Gardens {.title}"));
  assert.ok(!titledIn("# Of Gardens {.dropcap}\n\nThey are made."));
  assert.ok(!titledIn("# Of Gardens\n\nThey are made {.title}"));
  // the text under it may open on a drop capital, a picture between them or not
  assert.equal(
    renderPost("# Of Gardens {.title .dropcap}\n\n![A garden](/media/abc.jpg)\n\nThey are made."),
    '<h2 class="title">Of Gardens</h2>\n<figure class="figure"><img src="/media/abc.jpg" alt="A garden" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>\n' +
      '<p class="opens opens--section"><span class="dropcap">T</span>hey are made.</p>\n'
  );
  assert.ok(titledIn("# Of Gardens {.title .dropcap}\n\nThey are made."));
  // it is not of what the text says, where only the words are wanted, and is as it was typed where it is edited
  assert.equal(excerpt("# Of Gardens {.title}\n\nThey are made."), "They are made.");
  assert.equal(editable("# Of Gardens {.title}").blocks[0].html, "<h2>Of Gardens {.title}</h2>\n");
});

test("a picture kept here may say that it is made of squares", () => {
  const figure = (said) => renderPost(`![Cut up](/media/abc.jpg${said})`);
  assert.equal(figure("#grid=8x7"), '<figure class="figure figure--grid" data-grid="8x7"><img src="/media/abc.jpg" alt="Cut up" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>\n');
  assert.match(figure("#w=40,left,grid=3x12"), /^<figure class="figure figure--left figure--grid" data-grid="3x12"><img src="\/media\/abc\.jpg" alt="Cut up" style="width:40%"/);
  assert.match(figure("#right,grid=2x2"), /^<figure class="figure figure--right figure--grid" data-grid="2x2">/);
  // too few squares or too many is a picture like any other; said out of its place, or of a picture from elsewhere, it is no address the forum sets
  assert.equal(figure("#grid=1x7"), figure(""));
  assert.equal(figure("#grid=8x40"), figure(""));
  assert.doesNotMatch(figure("#grid=8x7,left"), /<figure|<img/);
  assert.doesNotMatch(renderPost("![Cut up](https://example.org/abc.jpg#grid=8x7)"), /data-grid/);
});

test("a picture kept here may say that it is the net of a solid, which the page may fold", () => {
  const figure = (said) => renderPost(`![The world, laid flat](/media/abc.webp${said})`);
  assert.equal(figure("#fold=dymaxion"), '<figure class="figure figure--fold" data-fold="dymaxion"><img src="/media/abc.webp" alt="The world, laid flat" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>\n');
  assert.match(figure("#w=80,fold=dymaxion"), /^<figure class="figure figure--fold" data-fold="dymaxion"><img src="\/media\/abc\.webp" alt="The world, laid flat" style="width:80%"/);
  assert.match(figure("#left,fold=Dymaxion"), /^<figure class="figure figure--left figure--fold" data-fold="dymaxion">/);
  // a net the page does not know is a picture like any other; so is a picture that says both things, or one from elsewhere
  assert.equal(figure("#fold=cube"), figure(""));
  assert.doesNotMatch(figure("#grid=8x7,fold=dymaxion"), /<figure|<img/);
  assert.doesNotMatch(figure("#fold=dymaxion,left"), /<figure|<img/);
  assert.doesNotMatch(renderPost("![The world](https://example.org/abc.webp#fold=dymaxion)"), /data-fold/);
});

test("a picture kept here may say that space is to be folded over it", () => {
  const figure = (said) => renderPost(`![A sheet of points and lines, half folded over](/media/abc.webp${said})`);
  assert.equal(figure("#fold=space"), '<figure class="figure figure--fold" data-fold="space"><img src="/media/abc.webp" alt="A sheet of points and lines, half folded over" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>\n');
  assert.match(figure("#w=90,fold=space"), /^<figure class="figure figure--fold" data-fold="space"><img src="\/media\/abc\.webp" alt="[^"]+" style="width:90%"/);
  // and its caption stands under it, as under any picture
  assert.match(renderPost('![A sheet](/media/abc.webp#fold=space "The long way, and the short")'), /data-fold="space"><img [^>]+><figcaption>The long way, and the short<\/figcaption><\/figure>/);
  assert.doesNotMatch(renderPost("![A sheet](https://example.org/abc.webp#fold=space)"), /data-fold/);
});

test("the asking for a drop capital is left out of an excerpt and kept as typed where a piece is edited", () => {
  assert.equal(excerpt("## Of Gardens {.dropcap}\n\nFirstly, they are made."), "Of Gardens Firstly, they are made.");
  const { blocks } = editable("## Of Gardens {.dropcap}\n\nFirstly, they are made.");
  assert.equal(blocks[0].src, "## Of Gardens {.dropcap}");
  assert.equal(blocks[0].html, "<h3>Of Gardens {.dropcap}</h3>\n");
  assert.equal(blocks[1].html, "<p>Firstly, they are made.</p>\n");
});

test("margin notes are plain text with bare links made clickable", () => {
  const html = renderNote('<b>no</b> & "so"\nnext line\n\nSee https://ok.example/a?b=1, then.');
  assert.equal(
    html,
    "<p>&lt;b&gt;no&lt;/b&gt; &amp; &quot;so&quot;<br>next line</p>" +
      '<p>See <a href="https://ok.example/a?b=1" rel="noopener noreferrer">https://ok.example/a?b=1</a>, then.</p>'
  );
  assert.doesNotMatch(renderNote("javascript:alert(1) [x](javascript:alert(1))"), /<a/);
});

test("an excerpt is plain text cut at a word", () => {
  const text = excerpt("# Title\n\nSome *emphasised* text.\n\n" + "word ".repeat(200), 80);
  assert.ok(text.length <= 81);
  assert.ok(text.startsWith("Title Some emphasised text. word"));
  assert.ok(text.endsWith("word…"));
});

/* names resolve against whatever the server knows; here, two articles and two members */
const NOBODY = { post: () => null, member: () => null, origin: "" };
const KNOWN = {
  post: (title) => ({ "on reading": { id: 7, title: "On Reading" }, "a & b": { id: 8, title: "A & B" } })[title.toLowerCase()] ?? null,
  member: (name) =>
    ({ mira: { id: 2, username: "mira", name: "Mira Okafor" }, "j.doe": { id: 3, username: "j.doe", name: "J <Doe>" } })[
      name.toLowerCase()
    ] ?? null,
  origin: "https://forum.example",
};

test("[[Title]] links to the article of that name", (t) => {
  useLookup(KNOWN);
  t.after(() => useLookup(NOBODY));

  assert.equal(renderPost("See [[on reading]]."), '<p>See <a class="wikilink" href="/p/7">On Reading</a>.</p>\n');
  assert.match(renderPost("See [[ On  Reading |that piece]]."), /<a class="wikilink" href="\/p\/7">that piece<\/a>/);
  assert.match(renderPost("[[A & B]]"), /href="\/p\/8">A &amp; B<\/a>/);

  // a name nothing answers to is left as words, marked as leading nowhere
  const missing = renderPost("See [[Not <written> yet]].");
  assert.doesNotMatch(missing, /<a /);
  assert.match(missing, /<span class="wikilink wikilink--missing"[^>]*>Not &lt;written&gt; yet<\/span>/);

  // code is left alone, and so is the text of a link
  assert.doesNotMatch(renderPost("`[[On Reading]]`"), /wikilink/);
  assert.doesNotMatch(renderPost("    [[On Reading]]"), /wikilink/);
});

test("@name tags a member, and only a member", (t) => {
  useLookup(KNOWN);
  t.after(() => useLookup(NOBODY));
  const tag = '<a class="mention" href="/m/mira">@Mira Okafor</a>';

  assert.equal(renderPost("Ask @mira."), `<p>Ask ${tag}.</p>\n`);
  assert.equal(renderPost("@MIRA, look"), `<p>${tag}, look</p>\n`);
  assert.equal(renderNote("Ask @mira.\n(@mira)"), `<p>Ask ${tag}.<br>(${tag})</p>`);
  // a name is escaped like anything else, and a dot inside a screen name belongs to it
  assert.match(renderPost("@j.doe."), /<a class="mention" href="\/m\/j\.doe">@J &lt;Doe&gt;<\/a>\./);

  for (const plain of ["mail a@mira.org", "@nobody said", "`@mira`", "[@mira](https://ok.example)"]) {
    assert.doesNotMatch(renderPost(plain), /class="mention"/, plain);
  }
  for (const plain of ["mail a@mira.org", "@nobody said", "https://ok.example/@mira"]) {
    assert.doesNotMatch(renderNote(plain), /class="mention"/, plain);
  }
});

test("what a text points at is read from it: articles linked and members tagged", (t) => {
  useLookup(KNOWN);
  t.after(() => useLookup(NOBODY));

  const found = references(
    [
      "[[On Reading]] and [[on reading|again]], [[Nowhere]], @mira and @mira, @nobody.",
      "[one](/p/12#notes) [two](https://forum.example/p/13) [three](https://elsewhere.example/p/14) [four](/p/x)",
      "`[[A & B]] @j.doe`",
    ].join("\n\n")
  );
  assert.deepEqual(found, { posts: [7, 12, 13], members: [2] });
  assert.deepEqual(taggedIn("@mira and @j.doe, then @mira again; not a@mira.org"), [2, 3]);
});

test("formulas are typeset, in the line and set apart", () => {
  const inline = renderPost("Euler's $e^{i\\pi} + 1 = 0$ is short.");
  assert.match(inline, /^<p>Euler&#39;s <span class="katex">[\s\S]*<\/span> is short\.<\/p>\n$/);
  assert.doesNotMatch(inline, /katex-display/);
  // the formula as typed travels with it, for those who read by ear
  assert.match(inline, /<annotation encoding="application\/x-tex">e\^\{i\\pi\} \+ 1 = 0<\/annotation>/);

  for (const apart of ["$$\n\\int_0^1 x^2 \\, dx\n$$", "$$\\int_0^1 x^2 \\, dx$$", "```math\n\\int_0^1 x^2 \\, dx\n```"]) {
    const html = renderPost(`Before.\n\n${apart}\n\nAfter.`);
    assert.match(html, /<p>Before\.<\/p>\n<div class="math"><span class="katex-display">[\s\S]*<\/div>\n<p>After\.<\/p>/, apart);
  }
  // set large in the middle of a line, too
  assert.match(renderPost("So $$a^2 + b^2 = c^2$$ holds."), /<p>So <span class="katex-display">[\s\S]*<\/span> holds\.<\/p>/);
});

test("a formula's own marks are not Markdown's", () => {
  const html = renderPost("Both $a_1 * b_1$ and $a_2 * b_2$ and *this*.");
  assert.equal(html.match(/<em>/g)?.length, 1, "only the words between stars are emphasised");
  assert.equal(html.match(/class="katex"/g)?.length, 2);
  assert.match(renderPost("$a < b$ & so"), /a &lt; b<\/annotation>/);
});

test("money and stray dollar signs are left alone", () => {
  for (const plain of [
    "It costs $5 to state and $10 to prove.",
    "A lone $ sign.",
    "Between $ this and that $ there are spaces.",
    "`$x^2$` in code",
    "    $x^2$ indented as code",
    "$$",
  ]) {
    assert.doesNotMatch(renderPost(plain), /katex/, plain);
  }
  assert.match(renderPost("It costs $5 to state and $10 to prove."), /\$5 to state and \$10 to prove/);
});

test("a formula that cannot be set is shown as typed, and nothing in one can run", () => {
  const broken = renderPost("$\\frac{1}{$");
  assert.match(broken, /class="katex-error"/);
  assert.match(broken, /\\frac\{1\}\{/);

  const html = renderPost("$\\href{javascript:alert(1)}{x}$ $\\htmlData{onclick=alert(1)}{y}$ $\\text{<script>alert(1)</script>}$");
  // the commands are shown as words that were not understood; no link, no attribute, no tag comes of them
  assert.doesNotMatch(html, /<a[\s>]|\shref=|\sonclick=|\sdata-|<script/i);
});

test("a picture alone in a paragraph is a figure, and its title the caption", () => {
  assert.equal(
    renderPost('![A tree](/media/abc123.png "An oak, in winter")'),
    '<figure class="figure"><img src="/media/abc123.png" alt="A tree" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
      "<figcaption>An oak, in winter</figcaption></figure>\n"
  );
  assert.doesNotMatch(renderPost("![A tree](https://img.example/t.png)"), /figcaption/);
  // in a line of words it stays in the line
  assert.match(renderPost("Here ![a tree](/media/abc123.png) is one."), /^<p>Here <img src="\/media\/abc123\.png"[^>]*> is one\.<\/p>/);
  assert.match(renderPost('![x](/media/a.png "A <b>bold</b> claim")'), /<figcaption>A &lt;b&gt;bold&lt;\/b&gt; claim<\/figcaption>/);
});

test("a text can be set with nothing under its pictures", () => {
  const text = 'Before.\n\n![A tree](/media/abc123.png#w=40,left "After an oak, in winter")\n\nAfter.';
  assert.equal(
    renderPost(text, { captions: false }),
    '<p>Before.</p>\n<figure class="figure figure--left"><img src="/media/abc123.png" alt="A tree" style="width:40%" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>\n<p>After.</p>\n'
  );
  // only for that text: the next one set has its captions
  assert.match(renderPost(text), /<figcaption>After an oak, in winter<\/figcaption>/);
  // what is said under a diagram that could not be drawn is still said
  assert.match(renderPost("```tikz\n\\draw (0,0) -- (1,1);\n```", { captions: false }), /<figcaption>/);
});

test("a picture that was sized is shown as wide as it was made, by a mark at the end of its address", () => {
  // the mark is taken off the address the picture is fetched from, and says how much of the column it takes
  assert.equal(
    renderPost('![A tree](/media/abc123.png#w=40 "An oak, in winter")'),
    '<figure class="figure"><img src="/media/abc123.png" alt="A tree" style="width:40%" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
      "<figcaption>An oak, in winter</figcaption></figure>\n"
  );
  assert.match(renderPost("Here ![a tree](/media/abc123.png#w=25) is one."), /^<p>Here <img src="\/media\/abc123\.png" alt="a tree" style="width:25%"[^>]*> is one\.<\/p>/);
  // it is never wider than the column nor too small to see, and a picture that was not sized says nothing of its width
  assert.match(renderPost("![x](/media/a.png#w=250)"), /<img src="\/media\/a\.png" alt="x" style="width:100%"[^>]*>/);
  assert.match(renderPost("![x](/media/a.png#w=1)"), /<img src="\/media\/a\.png" alt="x" style="width:5%"[^>]*>/);
  assert.doesNotMatch(renderPost("![x](/media/a.png)"), /style=/);
  // anything else after the address is not a size, and makes it an address that is not one of ours
  for (const address of ["/media/a.png#w=", "/media/a.png#w=4000", "/media/a.png#w=40;height:9", "/media/a.png#x=40", '/media/a.png#w=40"onload="x']) {
    assert.doesNotMatch(renderPost(`![x](${address})`), /<img|<figure|style=|onload/, address);
  }
});

test("pictures come from the web or from what was uploaded here, and nowhere else on this server", () => {
  for (const address of ["/media/../account", "/media/a/b.png", "/account", "/media/", "//evil.example/x.png", "media/abc.png"]) {
    assert.doesNotMatch(renderPost(`![x](${address})`), /<img|<figure/, address);
  }
});

const SQUARE = "\\begin{tikzcd}\n  A \\arrow[r] & B\n\\end{tikzcd}";

test("a block marked tikz is a diagram: its drawing where there is one, its source where there is not", (t) => {
  t.after(() => useLookup({ drawing: () => null }));
  const text = `Before.\n\n\`\`\`tikz A square, or half of one.\n${SQUARE}\n\`\`\`\n\nAfter.`;
  const asked = [];

  useLookup({ drawing: (source) => (asked.push(source), { src: "/tex/0123456789abcdef0123456789abcdef.svg", width: 120, height: 48 }) });
  const drawn = renderPost(text);
  assert.deepEqual(asked, [SQUARE], "the drawing is asked for by its source alone");
  assert.match(
    drawn,
    /<p>Before\.<\/p>\n<figure class="figure figure--diagram"><img src="\/tex\/0123456789abcdef0123456789abcdef\.svg" width="120" height="48" alt="A square, or half of one\." loading="lazy"><figcaption>A square, or half of one\.<\/figcaption><\/figure>\n<p>After\.<\/p>/
  );
  // without words of its own, the source is what a reader who cannot see it is told
  assert.match(renderPost(`\`\`\`tikz\n${SQUARE}\n\`\`\``), /alt="A diagram drawn from LaTeX: \\begin\{tikzcd\} A \\arrow\[r\] &amp; B \\end\{tikzcd\}"/);

  useLookup({ drawing: () => ({ error: "Undefined control sequence. Near: \\nothing" }) });
  const failed = renderPost(text);
  assert.match(failed, /<figure class="figure figure--undrawn"><pre><code>\\begin\{tikzcd\}\n {2}A \\arrow\[r\] &amp; B\n\\end\{tikzcd\}<\/code><\/pre>/);
  assert.match(failed, /<figcaption>This diagram could not be drawn\. Undefined control sequence\. Near: \\nothing<\/figcaption>/);

  useLookup({ drawing: () => null });
  assert.match(renderPost(text), /<figcaption>This diagram has not been drawn yet\.<\/figcaption>/);
  // any other block of code is shown as code
  assert.match(renderPost("```latex\n\\begin{tikzcd}\n```"), /^<pre><code class="language-latex">/);
});

test("the diagrams in a text are found, each once, and only where they would be drawn", () => {
  const other = "\\draw (0,0) -- (1,1);";
  const text = [
    `\`\`\`tikz\n${SQUARE}\n\`\`\``,
    `~~~TikZ with a caption\n${other}\n~~~`,
    `\`\`\`tikzcd\n${SQUARE}\n\`\`\``,
    `\`\`\`latex\n\\draw (2,2);\n\`\`\``,
    "Words about ```tikz in a line.",
  ].join("\n\n");
  assert.deepEqual(diagrams(text), [SQUARE, other]);
  assert.deepEqual(diagrams("No diagrams here, only `tikz` in passing."), []);
  assert.deepEqual(diagrams(`\`\`\`\`\n\`\`\`tikz\n${SQUARE}\n\`\`\`\n\`\`\`\``), [], "one quoted inside another block is not drawn");
});

test("an excerpt keeps formulas as typed and leaves pictures and diagrams out", (t) => {
  useLookup({ drawing: () => ({ src: "/tex/0123456789abcdef0123456789abcdef.svg", width: 1, height: 1 }) });
  t.after(() => useLookup({ drawing: () => null }));
  const text = excerpt(
    `Since $e^{i\\pi} = -1$ we have:\n\n$$\nx^2\n$$\n\n![A tree](/media/abc123.png "An oak")\n\n\`\`\`tikz\n${SQUARE}\n\`\`\`\n\nAnd so on.`
  );
  assert.equal(text, "Since e^{i\\pi} = -1 we have: x^2 And so on.");
});

test("how a text opens in a list is its first sentence, with (…) after it where the text goes on", () => {
  // the sentence ends at its first stop that another sentence follows, whichever stop it is
  assert.equal(firstSentence("Life is inefficient, and that is the point of it. What the market calls waste is slack."), "Life is inefficient, and that is the point of it. (…)");
  assert.equal(firstSentence("A school is a way of choosing ancestors! The rest follows."), "A school is a way of choosing ancestors! (…)");
  assert.equal(firstSentence("Is a tame animal still the animal it was? Nobody asks."), "Is a tame animal still the animal it was? (…)");
  assert.equal(firstSentence("“All men must die,” she said. “But we are not men.”"), "“All men must die,” she said. (…)");
  // a stop within it does not end it: after a title or an initial, in a figure, before a word in small letters
  assert.equal(firstSentence("Dr. Belyaev bred foxes for forty years. They changed."), "Dr. Belyaev bred foxes for forty years. (…)");
  assert.equal(firstSentence("She read Octavia E. Butler at 3.5 times the speed. Then slept."), "She read Octavia E. Butler at 3.5 times the speed. (…)");
  assert.equal(firstSentence("It is bred as much as taught... and that can be steered, e.g. by a school. What follows."), "It is bred as much as taught... and that can be steered, e.g. by a school. (…)");
  // a text that is one sentence and no more says nothing of going on
  assert.equal(firstSentence("The soul can be starved through the eye."), "The soul can be starved through the eye.");
  assert.equal(firstSentence(""), "");
  // it is looked for in the first thing that is read: not in a heading, a picture, a table or what is set as it was typed
  assert.equal(firstSentence("# A heading\n\n![a picture](/media/abc.jpg)\n\n*Emphasis* opens it, with a [link](/p/2). And on."), "Emphasis opens it, with a link. (…)");
  assert.equal(firstSentence("```\ncode. Here.\n```\n\nAfter the code. More."), "After the code. (…)");
  // a paragraph without a stop is the whole of it, and so is the first point of a list
  assert.equal(firstSentence("A line with no stop\n\nAnother paragraph."), "A line with no stop (…)");
  assert.equal(firstSentence("- a first point\n- a second point"), "a first point (…)");
  // one too long for a list is cut at a word, and the mark says what it always does
  const long = firstSentence(`A sentence ${"that goes on and on ".repeat(14)}to its end. Next.`);
  assert.ok(long.length <= 206 && /^A sentence that goes on and on .*\w \(…\)$/.test(long) && !/to its end|… \(…\)/.test(long), long);
  // nothing that was typed as markup comes through
  assert.equal(firstSentence("<b>Bold</b> & plain. More."), "<b>Bold</b> & plain. (…)");
});

test("without anything to resolve names against, they stay as typed", () => {
  assert.equal(renderPost("Ask @mira."), "<p>Ask @mira.</p>\n");
  assert.equal(renderNote("Ask @mira."), "<p>Ask @mira.</p>");
  assert.doesNotMatch(renderPost("[[On Reading]]"), /<a /);
  assert.deepEqual(references("[[On Reading]] @mira"), { posts: [], members: [] });
});

test("quotation marks are set as a printer sets them, opening and closing", () => {
  assert.equal(
    typeset(renderPost(`"It's 'so'," she said, "in the '90s." ("Twice.") The dogs' bowl; 'tis hers.`)),
    "<p>“It’s ‘so’,” she said, “in the ’90s.” (“Twice.”) The dogs’ bowl; ’tis hers.</p>\n"
  );
  // a quotation may open before a word that is set differently, and close after it
  assert.equal(typeset(renderPost(`"*Dune*" and *"Dune"* and "[Dune](/p/1)".`)).match(/[“”]/g).join(""), "“”“”“”");
  assert.match(typeset(renderPost("one\n\n\"two\"")), /<p>“two”<\/p>/);
  assert.match(typeset(renderPost("> \"Quoted,\" he wrote.")), /<p>“Quoted,” he wrote\.<\/p>/);
  assert.equal(typeset(renderNote(`He says "no"; I don't.`)), "<p>He says “no”; I don’t.</p>");
  assert.equal(typeset("nothing to set"), "nothing to set");
});

test("what is shown as it was typed keeps the marks it was typed with", () => {
  const html = typeset(renderPost('Run `say "hi"` or\n\n```\necho \'hi\'\n```\n\nand $f\'(x)$, which isn\'t "code".'));
  assert.match(html, /<code>say &quot;hi&quot;<\/code>/);
  assert.match(html, /echo &#39;hi&#39;/);
  assert.match(html, /application\/x-tex">f&#x27;\(x\)<\/annotation>/);
  assert.match(html, /which isn’t “code”\./);

  // addresses, a box being edited, and what is marked as typed are not text to set
  const page = typeset(
    `<a href="/x" title="the &quot;x&quot;">"x"</a><textarea>"draft"</textarea>` +
      `<input value="it&#39;s" /><div class="diff" data-typed><div><p>"old"</p></div><p>"new"</p></div><p>"after"</p>`
  );
  assert.equal(
    page,
    `<a href="/x" title="the &quot;x&quot;">“x”</a><textarea>"draft"</textarea>` +
      `<input value="it&#39;s" /><div class="diff" data-typed><div><p>"old"</p></div><p>"new"</p></div><p>“after”</p>`
  );
});
