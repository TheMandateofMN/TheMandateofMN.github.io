/*
 * The pages of the member log: the page the members are kept from, each
 * with their name, screen name, number and role, with under them those who
 * have been invited and have not come; the page someone is invited from;
 * the ones where what is kept of them is changed; the page someone comes to
 * by their link, where they take up their account; and, put away for now
 * (TEXTS), the texts, their words and the sending of them to many, and the
 * page a text about a piece is sent from.
 */

import { config } from "./config.mjs";
import { canLink, canTell, linkStands } from "./numbers.mjs";
import { held, isSister, isSubAdmin, standing } from "./permissions.mjs";
import { timeTag } from "./render.mjs";
import { EDIT_ROLES, NEW_ROLE } from "./roles.mjs";
import { MOST_WORDS, partsOf, WORDS } from "./texts.mjs";
import { csrfField, grip, html, isAdmin, memberHref, named, notice, page, pinMark, plural, raw, shell, wordmark } from "./views.mjs";

const TIMES = ["", "once", "twice"];

/** where someone on the list stands, in a few words */
function stands(contact, last) {
  if (contact.accepted_at)
    return html`<span class="tag tag--mark">Taken up</span>
      <span class="members__seen"
        ><a href="${memberHref(contact.username)}">${contact.username}</a> · ${raw(timeTag(contact.accepted_at))}${contact.stopped_at &&
        " · has asked for no more texts"}</span
      >`;
  const failed = last && !last.ok && html`<span class="members__seen numbers__failed">${last.detail}</span>`;
  // the link they hold, however it reached them, and until when it is good
  const link =
    linkStands(contact) && html`<span class="members__seen">Their link is good until ${raw(timeTag(contact.link_until))}</span>`;
  const lapsed = contact.lapsed_at && html` · not taken up; lapsed ${raw(timeTag(contact.lapsed_at))}`;
  if (contact.told > 0)
    return html`<span class="tag ${contact.lapsed_at || contact.stopped_at ? "tag--quiet" : "tag--new"}"
        >Texted ${TIMES[contact.told] ?? `${contact.told} times`}</span
      >
      <span class="members__seen"
        >${raw(timeTag(contact.told_at))}${contact.stopped_at && " · has asked for no more texts"}${lapsed}</span
      >${link}${failed}`;
  if (contact.linked_at)
    return html`<span class="tag ${contact.lapsed_at ? "tag--quiet" : "tag--new"}">Given a link</span>
      <span class="members__seen">${raw(timeTag(contact.linked_at))}${lapsed}</span>${link}${failed}`;
  if (contact.stopped_at) return html`<span class="tag tag--quiet">Asked for nothing more</span>`;
  return html`<span class="tag tag--quiet">Not invited yet</span>${failed}`;
}

/* what is written for an admin who sends someone their link from their own telephone or by letter */
const byHand = (issued) => `Gesserit: an account is waiting for you. Choose a password here, within ${config.inviteDays} days: ${issued.link}`;

/**
 * A link that was just made, shown this once for the admin to pass on: to
 * copy, or to send from their own telephone or by letter to the number or
 * the address that was put down, which opens there with the words ready.
 */
const issuedLink = (issued) =>
  issued &&
  html`<div class="notice notice--ok numbers__issued" role="status">
    <p>
      A link for <strong>${issued.name}</strong>, good for ${config.inviteDays} days. Send it to them yourself, however you
      reach them. It is shown only this once.
    </p>
    <p class="numbers__link">
      <code id="issued-link">${issued.link}</code>
      <button class="link" type="button" data-copy="issued-link" hidden>Copy</button>
      ${issued.number && html`<a class="link" href="sms:${issued.number}?&amp;body=${encodeURIComponent(byHand(issued))}">Text it yourself</a>`}
      ${issued.email &&
      html`<a class="link" href="mailto:${encodeURIComponent(issued.email).replace("%40", "@")}?subject=Gesserit&amp;body=${encodeURIComponent(byHand(issued))}"
        >Email it</a
      >`}
    </p>
    <p>
      It is theirs alone: whoever opens it sets a screen name and a password, and is in. A new link, or a text, ends
      this one.
    </p>
  </div>`;

/** how the sending that is under way stands, or how the last of it went */
const runNotice = (run) =>
  run &&
  html`<p class="notice notice--ok" role="status">
    ${run.over
      ? html`${run.what}: ${plural(run.done - run.failed, "text")} sent${run.failed > 0 && `, ${run.failed} could not be`}.`
      : html`${run.what}: ${run.done} of ${run.total} so far. <a href="/invitations">See how it stands</a>`}
  </p>`;

/**
 * A role, chosen from a list as a piece's status is: every role there is,
 * and at the end of them the way to a new one, which is typed. Without the
 * script the box to type in stands beside the list with a button; with it
 * the role is saved as it is chosen, and the box is there only when a new
 * role is asked for; and the last thing on a list in the log leads to where
 * the roles themselves are renamed and deleted. `plain` leaves the form
 * out, for a list that is part of a larger form.
 */
export function roleField({ id, title, roles, label, plain = false }) {
  const known = roles.some((role) => role === title);
  return html`<label class="${plain ? "" : "visually-hidden"}" for="${id}">${label}</label>
    <span class="role__fields">
      <select id="${id}" name="role" data-role>
        <option value="">—</option>
        ${title && !known && html`<option value="${title}" selected>${title}</option>`}
        ${roles.map((role) => html`<option value="${role}" ${role === title && raw("selected")}>${role}</option>`)}
        <option value="${NEW_ROLE}">New role…</option>
        ${!plain && html`<option value="${EDIT_ROLES}" data-href="/invitations/roles">Edit roles…</option>`}
      </select>
      <input class="role__new" name="new_role" maxlength="40" autocomplete="off" placeholder="New role" aria-label="A new role, typed" data-role-new />
    </span>`;
}

/**
 * Something in the log that is typed over where it stands, as a cell of a
 * sheet is (public/log.js): `shown` is what the log says, `value` what is
 * typed over, where that is the same thing, and `fetch` says it is asked
 * for instead, as a number is, of which the log shows only the end. Without
 * the script it is what it says and no more, and is changed under Edit.
 */
const cell = ({ action, name, shown, value, fetch = false, label, kind = "" }) =>
  html`<span
    class="cell${kind && ` cell--${kind}`}"
    data-cell
    data-action="${action}"
    data-name="${name}"
    ${fetch ? raw("data-fetch") : html`data-value="${value ?? ""}"`}
    data-label="${label}"
    >${shown || html`<span class="members__none">—</span>`}</span
  >`;

/**
 * Which layer of the inner site someone is to be of when they come: the middle shell, as a
 * sister, which is what is chosen unless an admin chooses otherwise; or the hidden core.
 */
export const shellField = (shell) =>
  html`<label for="shell">Layer</label>
    <select id="shell" name="shell">
      <option value="middle" ${shell !== "core" && raw("selected")}>Middle shell: a sister, who reads what is released</option>
      <option value="core" ${shell === "core" && raw("selected")}>Hidden core: the inner circle, who see everything</option>
    </select>`;

const roleForm = ({ session, action, id, title, roles, label }) =>
  html`<form class="role" method="post" action="${action}" data-autosave>
    ${csrfField(session)} ${roleField({ id, title, roles, label })}
    <button class="link" type="submit">Set</button>
  </form>`;

/**
 * The member log: the members, each with their name, their screen name,
 * their number and their role, and for the admins those who have been
 * invited and have not come, with the same of each, and the way to invite
 * another. The main admin stands first, pinned there as the piece the
 * corpus is drawn around is in Editorial, and nobody is pinned or unpinned
 * from here; the rest are in the order their keeper has put them in, which
 * an admin changes by dragging a row. `members` is everyone; `list` is everyone on the list people are
 * invited from, each with `shown`, their number covered but for its end, and
 * `address`, their address covered likewise, or null for whoever is not an
 * admin; `reach` is the same by member, for those who have come; `last` is
 * what last happened with each; `unsendable` is why no text can be sent.
 * `issued` is a link just made, `password` a password just issued,
 * `changed` a member whose permissions were just chosen.
 */
export function invitationsPage({
  session,
  members,
  roles,
  list,
  reach = new Map(),
  last,
  run,
  unsendable,
  blocked,
  failed,
  said,
  issued,
  password,
  changed,
}) {
  const admin = isAdmin(session);
  // only the main admin can hand that place on to another admin
  const iAmMain = members.some((member) => member.main && member.id === session.user.id);
  // a sub-admin who manages the members reaches the members and no further: not an admin, not another sub-admin
  const within = (member) => admin || (member.role !== "admin" && !isSubAdmin(member));
  const busy = Boolean(run && !run.over);
  const texting = config.texts && !blocked && !unsendable;
  const none = html`<span class="members__none">—</span>`;
  /*
   * What someone is reached by, as the log shows it: the end of their number, which is typed over
   * where it stands (`action` is where that is sent), and under it their address covered.
   */
  // (it is typed over there whether or not a number can be kept yet: with no key to seal one with, what is typed
  // is not kept, and the box says why)
  const reached = (contact, action, name) => html`${cell({ action, name: "number", shown: contact?.shown, fetch: true, label: `Phone number of ${name}`, kind: "number" })}${contact?.address &&
  html`<span class="numbers__address">${contact.address}</span>`}`;

  const memberRow = (member) => {
    const self = member.id === session.user.id;
    const sub = isSubAdmin(member);
    // what they may do, where it is more than a member may: said small, under the role
    const sister = isSister(member);
    const more = [
      member.role === "admin" ? "Admin" : sister ? "Sister" : sub && "Sub-admin",
      Boolean(member.mentat) && !sister && "Mentat",
      ...(sub ? held(member).map((permission) => permission.name) : []),
      !member.active && "removed",
    ].filter(Boolean);
    return html`<tr data-id="${member.id}" class="${member.active ? "" : "is-removed"}">
      ${admin &&
      html`<td class="ledger__move">
        ${member.main ? pinMark("The main admin, who stands first") : grip(member.name)}
      </td>`}
      <td>
        <strong><a href="${memberHref(member.username)}">${member.name}</a></strong
        >${self && html` <span class="members__you">(you)</span>`}
      </td>
      <td class="members__username">
        ${admin
          ? cell({ action: `/members/${member.id}/username`, name: "username", shown: member.username, value: member.username, label: `Screen name of ${member.name}` })
          : member.username}
      </td>
      ${admin && html`<td class="numbers__number">${reached(reach.get(member.id), `/members/${member.id}/number`, member.name)}</td>`}
      <td class="members__role">
        ${admin
          ? roleForm({ session, action: `/members/${member.id}/role`, id: `role-m${member.id}`, title: member.title || "", roles, label: `Role of ${member.name}` })
          : member.title || none}
        ${more.length > 0 && html`<span class="members__can">${more.join(" · ")}</span>`}
      </td>
      ${/* the way to change what is kept of them stands in a column of its own, so that it is in the same place in every row */ ""}
      <td class="members__edit">${admin && html`<a class="link" href="/members/${member.id}/edit">Edit</a>`}</td>
      <td class="members__actions">
        ${/* handing on the place of the main admin is not done from the log: it is done from the server (npm run add-user -- --main) */ ""}
        ${admin &&
        !self &&
        member.role !== "admin" &&
        !sister &&
        Boolean(member.active) &&
        html`<a class="link" href="/members/${member.id}/permissions">${sub ? "Permissions" : "Make sub-admin"}</a>`}
        ${/* an admin gives a new password from the page a member is edited on; a sub-admin, who has no such page, from here */ ""}
        ${!admin &&
        !self &&
        !member.main &&
        within(member) &&
        html`<form method="post" action="/members/${member.id}/password">
          ${csrfField(session)}
          <button
            class="link"
            type="submit"
            data-confirm="Give ${member.name} a new password? Their old one stops working."
          >
            New password
          </button>
        </form>`}
        ${!self &&
        member.role !== "admin" &&
        within(member) &&
        html`<form method="post" action="/members/${member.id}/${member.active ? "remove" : "restore"}">
          ${csrfField(session)}
          ${member.active
            ? html`<button
                class="link link--danger"
                type="submit"
                data-confirm="Remove ${member.name}? They are signed out and can no longer sign in. What they have written stays.${sub &&
                " They stop being a sub-admin, and come back as a member if they are restored."}"
              >
                Remove
              </button>`
            : html`<button class="link" type="submit">Restore</button>`}
        </form>`}
      </td>
    </tr>`;
  };

  const invitedRow = (contact) => html`<tr>
    <td><strong>${contact.name}</strong></td>
    <td class="members__username">
      ${cell({ action: `/invitations/${contact.id}/screen-name`, name: "screen_name", shown: contact.screen_name, value: contact.screen_name, label: `Screen name proposed for ${contact.name}` })}
    </td>
    <td class="numbers__number">${reached(contact, `/invitations/${contact.id}/number`, contact.name)}</td>
    <td class="members__role">
      ${roleForm({ session, action: `/invitations/${contact.id}/role`, id: `role-c${contact.id}`, title: contact.title || "", roles, label: `Role of ${contact.name}` })}
      ${/* which layer they come in to, which is changed under Edit */ ""}
      <span class="members__can">${contact.shell === "core" ? "For the core" : "Sister"}</span>
    </td>
    <td>${stands(contact, last.get(contact.id))}</td>
    <td class="members__actions">
      <a class="link" href="/invitations/${contact.id}">Edit</a>
      ${canLink(contact) &&
      !busy &&
      html`<form method="post" action="/invitations/${contact.id}/link">
        ${csrfField(session)}
        <button
          class="link"
          type="submit"
          ${linkStands(contact) && html`data-confirm="Make a new link for ${contact.name}? The one they have now stops working."`}
        >
          ${linkStands(contact) ? "New link" : "Make a link"}
        </button>
      </form>`}
      ${canTell(contact) &&
      texting &&
      !busy &&
      html`<form method="post" action="/invitations/${contact.id}/tell">
        ${csrfField(session)}
        <button
          class="link"
          type="submit"
          data-confirm="Text ${contact.name} ${contact.told === 0 ? "the announcement" : "the second message, which is the last they can be sent"}?${linkStands(
            contact
          ) && " The link they have now stops working."}"
        >
          ${contact.told === 0 ? "Text them" : "Text once more"}
        </button>
      </form>`}
    </td>
  </tr>`;

  // whoever has come in is among the members above, with the number they were invited by: under them are those still to come
  const invited = (list ?? []).filter((contact) => !(contact.accepted_at && contact.user_id));
  // the main admin stands first in a body of their own, outside the order the rest are dragged into
  const first = members.filter((member) => member.main);
  const rest = members.filter((member) => !member.main);

  return page({
    title: "Member Log",
    session,
    // the log is given no more of the page than its few columns need, and stands clear of both its edges
    width: "log",
    current: "invitations",
    scripts: admin ? ["scribe", "log"] : [],
    main: html`
      <h1 class="page-title page-title--log">Member Log</h1>
      ${notice(failed)} ${said && notice(said, "ok")} ${issuedLink(issued)} ${config.texts && runNotice(run)}
      ${password &&
      html`<div class="notice notice--ok" role="status">
        <p>
          <strong>${password.name}</strong> can now sign in. Pass these on; the password is shown only this
          once.
        </p>
        <dl class="issued">
          <dt>Screen name</dt>
          <dd><code>${password.username}</code></dd>
          <dt>Password</dt>
          <dd><code>${password.password}</code></dd>
        </dl>
      </div>`}
      ${changed &&
      notice(
        isSubAdmin(changed)
          ? `${changed.name} is a sub-admin, and can now: ${held(changed)
              .map((permission) => permission.name.toLowerCase())
              .join(", ")}.`
          : `${changed.name} is a member, with nothing more than any member can do.`,
        "ok"
      )}
      <table class="members members--roles members--log">
        <thead>
          <tr>
            ${admin && html`<th class="ledger__move"><span class="visually-hidden">Order</span></th>`}
            <th scope="col">Name</th>
            <th scope="col">Screen name</th>
            ${admin && html`<th scope="col">Phone</th>`}
            <th scope="col" class="members__role">Role</th>
            <th scope="col" class="members__edit"><span class="visually-hidden">Edit</span></th>
            <th scope="col"><span class="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        ${first.length > 0 && html`<tbody class="ledger__pinned">${first.map(memberRow)}</tbody>`}
        <tbody ${admin && raw("data-order")}>
          ${rest.map(memberRow)}
        </tbody>
      </table>
      ${admin &&
      html`<form method="post" action="/members/order" data-order-form hidden>
        ${csrfField(session)}
        <input type="hidden" name="ids" value="" />
      </form>`}

      ${invited.length > 0 &&
      html`<h2 class="section-title" id="invited">Invited</h2>
        <table class="members members--roles members--log numbers">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Screen name</th>
              <th scope="col">Phone</th>
              <th scope="col">Role</th>
              <th scope="col">Where they stand</th>
              <th scope="col"><span class="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            ${invited.map(invitedRow)}
          </tbody>
        </table>
        <p class="hint numbers__lead">
          A number and an address are kept sealed, and shown here by their ends; open someone to see or change them. A link
          not taken up in ${config.inviteDays} days stops working, and whoever it was for is invited again if you choose.
        </p>`}

      ${admin &&
      html`<p class="invitations__foot invitations__foot--log">
        ${config.texts && html`<a class="link" href="/invitations/texts">Texts</a>`}
        <a class="link" href="/invitations/roles">Roles</a>
        <a class="button button--small" href="/invitations/new">Add Member</a>
      </p>`}
    `,
  });
}

/**
 * The roles there are, where an admin changes them: each is typed over to
 * rename it, for everyone who has it, or deleted, which leaves whoever had
 * it with none; and a new one is added at the foot. `list` is every role
 * with how many have it; `typed` is a new one that could not be added.
 */
/* a number as it is written out: the roles are counted in words */
const UNITS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** a count in words, with a capital: "One", "Twenty-three", "One hundred and four". Past the hundreds it is left in figures */
export function inWords(n) {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return UNITS[n];
  if (n < 100) return n % 10 === 0 ? TENS[n / 10] : `${TENS[Math.floor(n / 10)]}-${UNITS[n % 10].toLowerCase()}`;
  const rest = n % 100;
  return `${UNITS[Math.floor(n / 100)]} hundred${rest ? ` and ${inWords(rest).toLowerCase()}` : ""}`;
}

export function rolesPage({ session, list, error, said, typed = "" }) {
  return page({
    title: "Roles",
    session,
    current: "invitations",
    // (log.js types a name over where it stands; scribe.js moves a row, as it does in Editorial and the log)
    scripts: ["log", "scribe"],
    main: html`
      <div class="sheet-form sheet-form--roles">
        <h1 class="page-title">Roles</h1>
        ${notice(error)} ${said && notice(said, "ok")}
        <table class="members members--log roles">
          <thead>
            <tr>
              <th class="ledger__move"><span class="visually-hidden">Order</span></th>
              <th scope="col">Role</th>
              <th scope="col">Held by</th>
              <th scope="col"><span class="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          ${/* a role is moved up or down the list by its handle, or by its row: the order is the one they are offered in */ ""}
          <tbody data-order>
            ${list.map(
              (role) =>
                html`<tr data-id="${role.id}">
                  <td class="ledger__move">${grip(role.name)}</td>
                  <td>
                    <form class="roles__name" method="post" action="/invitations/roles/${role.id}">
                      ${csrfField(session)}
                      <label class="visually-hidden" for="role-${role.id}">Name of the role ${role.name}</label>
                      <input class="cell__input" id="role-${role.id}" name="name" value="${role.name}" maxlength="40" autocomplete="off" required />
                      <button class="link" type="submit">Rename</button>
                    </form>
                  </td>
                  <td class="roles__held">${role.held === 0 ? html`<span class="members__none">None</span>` : inWords(role.held)}</td>
                  <td class="members__actions">
                    <form method="post" action="/invitations/roles/${role.id}/remove">
                      ${csrfField(session)}
                      <button
                        class="link link--danger"
                        type="submit"
                        data-confirm="Delete the role ${role.name}?${role.held > 0
                          ? ` ${role.held === 1 ? "The one person who has it is" : `The ${inWords(role.held).toLowerCase()} people who have it are`} left with no role.`
                          : " Nobody has it."}"
                      >
                        Delete
                      </button>
                    </form>
                  </td>
                </tr>`
            )}
          </tbody>
        </table>
        ${list.length === 0 && html`<p class="empty">There are no roles yet.</p>`}
        <form class="form form--inline roles__add" method="post" action="/invitations/roles">
          ${csrfField(session)}
          <label class="visually-hidden" for="new-role">Role name</label>
          <input id="new-role" name="name" value="${typed}" maxlength="40" autocomplete="off" placeholder="Role name" required />
          <button class="button button--small" type="submit">Add role</button>
        </form>
        <form method="post" action="/invitations/roles/order" data-order-form hidden>
          ${csrfField(session)}
          <input type="hidden" name="ids" value="" />
        </form>
        <p class="sheet-form__back sheet-form__back--end"><a class="link link--quiet" href="/invitations">Back to the Member Log</a></p>
      </div>
    `,
  });
}

/**
 * Where someone is invited from: who they are, the screen name proposed for
 * them, how they are reached and what role they are to have. What comes of
 * it is a link of their own, to be passed on. `blocked` is why nothing to
 * reach them by can be kept, if nothing can.
 */
export function invitePage({ session, roles, blocked, error, values = {} }) {
  return page({
    title: "Add Member",
    session,
    current: "invite",
    main: html`
      <div class="sheet-form">
      <h1 class="page-title">Add Member</h1>
      <form class="form invite" method="post" action="/invitations">
        ${csrfField(session)} ${notice(error)}
        <label for="name">Name</label>
        <input id="name" name="name" value="${values.name || ""}" maxlength="80" autocomplete="off" required autofocus />
        <label for="screen_name">Screen name</label>
        <input
          id="screen_name"
          name="screen_name"
          value="${values.screenName || ""}"
          maxlength="32"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
        />
        <p class="hint">Proposed by Reverend Mother upon Invitation. Invitee may keep or choose another.</p>
        ${/* with no key to seal a number with, none is asked for: someone is added by a link alone, and nothing is said of it here */ ""}
        ${!blocked &&
        html`<label for="number">Phone number</label>
              <input id="number" name="number" value="${values.number || ""}" maxlength="24" inputmode="tel" autocomplete="off" placeholder="+1 415 555 0100" />
              <label for="email">Email address</label>
              <input id="email" name="email" type="email" value="${values.email || ""}" maxlength="254" autocomplete="off" spellcheck="false" />
              <p class="hint">
                One, both or neither. Each is kept sealed. A number without a country code is taken to be in the United States
                or Canada.
              </p>`}
        <div class="role role--field">${roleField({ id: "role", title: values.title || "", roles, label: "Role", plain: true })}</div>
        ${shellField(values.shell)}
        <p class="hint">A sister sees only the Apocrypha that has been released to the middle shell, and may comment there.</p>
        ${/* someone can still be put down without a link being made (the form sent with no "then"), though no button here does it now */ ""}
        <div class="compose__actions">
          <button class="button button--small" type="submit" name="then" value="link">Add Member</button>
          <a class="compose__cancel" href="/invitations">Cancel</a>
        </div>
      </form>
      <p class="hint sheet-form__after">
        Adding someone makes a link of their own, good for ${config.inviteDays} days, which you send them yourself; nothing is
        sent to them from here${config.texts && " unless you text it"}. By it they set their screen name and a password, and are in.
      </p>
      </div>
    `,
  });
}

/**
 * The texts: the sending of the announcement to everyone at once, what each
 * kind of text says, and the trying of one. `list` is everyone invited;
 * `blocked` is why no number can be kept, and `unsendable` why no text can
 * be sent.
 */
export function textsPage({ session, list, words, run, blocked, unsendable, failed, said }) {
  // the announcement goes to those nobody has invited yet: whoever holds a link an admin made is texted one by one, if at all
  const untold = list.filter((each) => each.told === 0 && canTell(each) && !linkStands(each)).length;
  const waiting = list.filter((each) => each.told > 0 && canTell(each)).length;
  const busy = Boolean(run && !run.over);
  const texting = !blocked && !unsendable;
  return page({
    title: "Texts",
    session,
    current: "invite",
    main: html`
      <p class="rubric"><a href="/invitations">Member Log</a></p>
      <h1 class="page-title">Texts</h1>
      ${notice(failed)} ${said && notice(said, "ok")} ${runNotice(run)}
      <p class="hint numbers__lead">
        A text goes from the forum’s own number, not from yours. ${blocked || unsendable || ""}
        ${(blocked || unsendable) && "Until then, people are invited by a link you pass on."}
      </p>

      ${texting &&
      (untold > 0 || waiting > 0) &&
      html`<h2 class="section-title">Text them</h2>
        <div class="numbers__sends">
          ${untold > 0 &&
          html`<form method="post" action="/invitations/tell">
            ${csrfField(session)}
            <input type="hidden" name="which" value="first" />
            <button
              class="button"
              type="submit"
              ${busy && raw("disabled")}
              data-confirm="Text the announcement to ${plural(untold, "person", "people")}, in order? This cannot be taken back."
            >
              Text the announcement to ${untold === 1 ? "the one" : `all ${untold}`} not yet invited
            </button>
          </form>`}
          ${waiting > 0 &&
          html`<form method="post" action="/invitations/tell">
            ${csrfField(session)}
            <input type="hidden" name="which" value="again" />
            <button
              class="button button--quiet"
              type="submit"
              ${busy && raw("disabled")}
              data-confirm="Text the second message to ${plural(waiting, "person", "people")} who ${waiting === 1 ? "has" : "have"} not taken up an account? It is the last they can be sent."
            >
              Text the second message to the ${waiting} who ${waiting === 1 ? "has" : "have"} not come
            </button>
          </form>`}
        </div>
        <p class="hint">
          Each is sent a link of their own, good for ${config.inviteDays} days, by which they set a password and come in.
          Nobody is texted more than ${config.mostTellings === 2 ? "twice" : `${config.mostTellings} times`} about an account
          they have not taken up. The announcement passes over those put down without a number, and those who hold a link
          you made for them, who can be texted one by one.
        </p>`}

      <h2 class="section-title" id="words">What the texts say</h2>
      <form class="form" method="post" action="/invitations/words#words">
        ${csrfField(session)}
        ${Object.entries(WORDS).map(
          ([kind, { name, says }]) =>
            html`<label for="words-${kind}">${name}</label>
              <p class="hint">
                ${says} As it stands, with its link${kind === "piece" && " and before its title"}, it is sent in
                ${plural(partsOf(kind, words[kind]), "part")}; each part is charged as a text.
              </p>
              <textarea id="words-${kind}" name="${kind}" rows="3" maxlength="${MOST_WORDS}" required>${words[kind]}</textarea>`
        )}
        <div class="compose__actions">
          <button class="button" type="submit">Save</button>
        </div>
      </form>

      ${texting &&
      html`<h2 class="section-title" id="try">See how it reads</h2>
        <form class="form form--inline form--one" method="post" action="/invitations/try#try">
          ${csrfField(session)}
          <div>
            <label for="try-number">A number of your own</label>
            <input id="try-number" name="number" maxlength="24" inputmode="tel" autocomplete="off" required />
          </div>
          <button class="button button--quiet" type="submit">Send the announcement there</button>
        </form>
        <p class="hint">The number is used once and not kept. The link in it leads to the sign-in page.</p>`}
    `,
  });
}

/**
 * One of those on the list, with their number and their address in full, to
 * change or take off. Each of the two is "" for someone who has none and
 * null for one that cannot be read; `keeps` is whether either can be kept
 * at all.
 */
export function numberPage({ session, contact, number, email, roles, keeps, place, total, error, values = {} }) {
  const came = Boolean(contact.accepted_at);
  const kept = number !== "" || email !== "";
  const unread = "What is kept for them cannot be read: it was sealed with another key. Left empty, it stays as it is; what is typed here takes its place.";
  return page({
    title: contact.name,
    session,
    current: "invite",
    main: html`
      <p class="rubric"><a href="/invitations">Member Log</a></p>
      <h1 class="page-title">${contact.name}</h1>
      <form class="form form--narrow invite" method="post" action="/invitations/${contact.id}">
        ${csrfField(session)} ${notice(error)}
        <label for="name">Name</label>
        <input id="name" name="name" value="${values.name ?? contact.name}" maxlength="80" autocomplete="off" required />
        ${!came &&
        html`<label for="screen_name">Screen name</label>
          <p class="hint">The one proposed for them. They may keep it or set another as they come in.</p>
          <input
            id="screen_name"
            name="screen_name"
            value="${values.screenName ?? contact.screen_name ?? ""}"
            maxlength="32"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
          />`}
        ${keeps
          ? html`<label for="number">Phone number</label>
              ${number === null && html`<p class="hint">${unread}</p>`}
              <input id="number" name="number" value="${values.number ?? number ?? ""}" maxlength="24" inputmode="tel" autocomplete="off" placeholder="+1 415 555 0100" />
              <label for="email">Email address</label>
              ${email === null && html`<p class="hint">${unread}</p>`}
              <input id="email" name="email" type="email" value="${values.email ?? email ?? ""}" maxlength="254" autocomplete="off" spellcheck="false" />
              <p class="hint">Either may be left empty: neither is needed for the link they are invited by.</p>`
          : kept &&
            html`<p class="hint">
              What they are reached by is kept sealed, and stays as it is: it cannot be read or changed until NUMBERS_KEY is set on
              the server.
            </p>`}
        ${!came &&
        html`<div class="role role--field">
          ${roleField({ id: "role", title: values.title ?? contact.title ?? "", roles, label: "Role", plain: true })}
        </div>
        ${shellField(values.shell ?? contact.shell)}`}
        ${config.texts
          ? html`<label for="place">Their place in the list</label>
              <p class="hint">From 1 to ${total}. When the announcement is texted to everyone, it goes in this order.</p>
              <input id="place" name="place" value="${values.place ?? place}" inputmode="numeric" maxlength="5" required />`
          : html`<input type="hidden" name="place" value="${values.place ?? place}" />`}
        <div class="compose__actions">
          <button class="button button--small" type="submit">Save</button>
          <a class="compose__cancel" href="/invitations">Cancel</a>
        </div>
      </form>
      <form class="compose__delete" method="post" action="/invitations/${contact.id}/remove">
        ${csrfField(session)}
        <button
          class="link link--danger"
          type="submit"
          data-confirm="Take ${contact.name} off the list? ${kept && "What they are reached by is deleted, and a"}${!kept && "A"} link they were given stops working.${came &&
          " Their account stays, and is sent no more texts."}"
        >
          Take them off the list
        </button>
      </form>
    `,
  });
}

/**
 * Where an admin changes a member's line in the log: what they are called,
 * the screen name they sign in with, the number the log has for them, and
 * their role, and what the admins have noted of them, which only the admins
 * see. A member changes their own screen name in their preferences; this is
 * for when it is asked of an admin. `number` is their number in full, "" if
 * there is none and null if there is one that cannot be read; `roles` is
 * every role there is, and `notes` what has been noted. Whether a number can be kept is said only
 * when one is typed and cannot be.
 */
export function memberEditPage({ session, member, number = "", roles = [], notes = "", main = false, mentat = null, iAmMain = false, error, values = {} }) {
  const self = member.id === session.user.id;
  const sister = isSister(member);
  const isMentat = Boolean(mentat) && mentat.id === member.id;
  // who is the Mentat is theirs to hand on or lay down while there is one; when there is none, the main admin names one
  const iNameMentat = mentat ? mentat.id === session.user.id : iAmMain;
  return page({
    title: member.name,
    session,
    current: "invite",
    main: html`
      <div class="sheet-form sheet-form--member">
        <h1 class="page-title">${member.name}</h1>
        <form class="form" method="post" action="/members/${member.id}/edit">
          ${csrfField(session)} ${notice(error)}
          <label for="name">Name</label>
          <input id="name" name="name" value="${values.name ?? member.name}" maxlength="80" autocomplete="off" required />
          <label for="username">Screen name</label>
          <input
            id="username"
            name="username"
            value="${values.username ?? member.username}"
            maxlength="32"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            required
          />
          <label for="number">Phone number</label>
          <input id="number" name="number" value="${values.number ?? number ?? ""}" maxlength="24" inputmode="tel" autocomplete="off" placeholder="+1 415 555 0100" />
          ${number === null &&
          html`<p class="hint">A number is kept for them that cannot be read here. Left empty, it stays as it is; what is typed takes its place.</p>`}
          <div class="role role--field">
            ${roleField({ id: "role", title: values.title ?? member.title ?? "", roles, label: "Role", plain: true })}
          </div>
          <label for="notes">Notes</label>
          <textarea class="sheet-form__notes" id="notes" name="notes" rows="5" maxlength="20000">${values.notes ?? notes}</textarea>
          <div class="compose__actions">
            <button class="button button--small" type="submit">Save</button>
            <a class="compose__cancel" href="/invitations">Cancel</a>
          </div>
        </form>
        ${/* which layer of the inner site they are of (src/shells.mjs), which is an admin's to say of anyone but an admin
             and themselves: a sister is brought into the core, or one of the core made a sister */ ""}
        <p class="hint sheet-form__layer">
          ${sister
            ? html`${member.name} is a sister, of the middle shell: they read the Apocrypha that has been released there, say what they have to
                say beneath it, and see nothing else.`
            : html`${member.name} is of the hidden core${member.role === "admin" && ", as every admin is"}${Boolean(member.active) &&
                ", and of the inner circle that is asked before anything is released"}${isMentat && html`; and is <strong>the Mentat</strong>, by whose leave alone a piece is released`}.`}
        </p>
        ${!self &&
        member.role !== "admin" &&
        html`<form class="sheet-form__more" method="post" action="/members/${member.id}/shell">
          ${csrfField(session)}
          <input type="hidden" name="shell" value="${sister ? "core" : "middle"}" />
          <button
            class="link link--quiet"
            type="submit"
            data-confirm="${sister
              ? `Bring ${member.name} into the hidden core? They will see everything the core has: every piece, published or not, the members and the rest.`
              : `Make ${member.name} a sister, of the middle shell? They will see only the Apocrypha that has been released there.${isSubAdmin(member) ? " They stop being a sub-admin." : ""}${isMentat ? " They stop being the Mentat." : ""}`}"
          >
            ${sister ? "Bring into core" : "Make sister"}
          </button>
        </form>`}
        ${iNameMentat &&
        !sister &&
        Boolean(member.active) &&
        html`<form class="sheet-form__more" method="post" action="/members/${member.id}/mentat">
          ${csrfField(session)}
          <input type="hidden" name="mentat" value="${isMentat ? "0" : "1"}" />
          <button
            class="link link--quiet"
            type="submit"
            data-confirm="${isMentat
              ? `${self ? "You" : member.name} will no longer be the Mentat. Nothing is then released but by everyone’s consent, until the main admin names another.`
              : mentat
                ? `Hand the place of the Mentat to ${member.name}? By their leave alone a piece may then be released to the middle shell, or from it to the outer site, and no longer by yours.`
                : `Name ${member.name} the Mentat? By their leave alone a piece may then be released to the middle shell, or from it to the outer site.`}"
          >
            ${isMentat ? "Lay down Mentat" : mentat ? "Hand on Mentat" : "Name Mentat"}
          </button>
        </form>`}
        ${/* a new password is given from here, and is shown once in the log it leads back to. Nobody gives one to themselves this
             way, nor to the main admin, whose password is theirs alone to change */ ""}
        ${member.id !== session.user.id &&
        !main &&
        html`<form class="sheet-form__more" method="post" action="/members/${member.id}/password">
          ${csrfField(session)}
          <button class="link link--quiet" type="submit" data-confirm="Give ${member.name} a new password? Their old one stops working.">
            New password
          </button>
        </form>`}
      </div>
    `,
  });
}

/* ------------------------------------------------------- taking it up */

/** the page a link in a text leads to: `found` is whose invitation it is, or null if it has ended */
export function welcomePage({ found, token, error, values = {} }) {
  if (!found)
    return shell({
      title: "Invitation",
      bodyClass: "gate",
      body: html`
        <main class="gate__leaf">
          <p class="gate__mark"><a href="${config.landingUrl}">${wordmark}</a></p>
          <h1 class="rubric gate__title">This invitation has ended</h1>
          <p class="gate__says">
            The link has been used, or its time has run out. If you have chosen a password already,
            <a href="/login">sign in</a>. Otherwise ask to be invited again.
          </p>
          <div class="gate__rule" aria-hidden="true"></div>
        </main>
      `,
    });
  return shell({
    title: "Welcome",
    bodyClass: "gate",
    body: html`
      <main class="gate__leaf">
        <p class="gate__mark"><a href="${config.landingUrl}">${wordmark}</a></p>
        <h1 class="rubric gate__title">Welcome, ${found.name}</h1>
        <p class="gate__says">An account is waiting for you. Set your screen name and a password to take it up, and you are in.</p>
        <form class="form gate__form" method="post" action="/welcome/${token}">
          ${notice(error)}
          <label for="username">Screen name</label>
          <input
            id="username"
            name="username"
            value="${values.username ?? ""}"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            maxlength="32"
            required
          />
          <label for="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            minlength="${config.minPasswordLength}"
            maxlength="200"
            required
            autofocus
          />
          <button class="button" type="submit">Enter</button>
        </form>
        <p class="gate__says gate__says--small">
          You will sign in with these from now on. At least ${config.minPasswordLength} characters; a few unrelated words make
          a good password.
        </p>
        <div class="gate__rule" aria-hidden="true"></div>
      </main>
    `,
  });
}

/* ------------------------------------------------- a text about a piece */

/** where the main admin sends a text about a piece: `due` is how many are to be told of it and have not been */
export function pieceTextPage({ session, post, words, due, already, unsendable, run, error }) {
  const name = named(post.title, post.body, 80);
  const work = post.kind === "work";
  return page({
    title: "Text this piece",
    session,
    current: "post",
    main: html`
      <p class="rubric"><a href="/p/${post.id}">${name}</a></p>
      <h1 class="page-title">Text this piece</h1>
      ${unsendable && notice(unsendable)} ${notice(error)} ${runNotice(run)}
      <p class="hint">
        ${work
          ? "A work added to the foundations is a change to the corpus, and goes to the members who asked, in their preferences, to be notified of all changes to it."
          : "A new piece goes to the members who are notified of all new pieces, which is every member who has not said otherwise, and to those notified of all changes to the corpus."}
        It reaches those with a number here.
        ${already > 0 && `${plural(already, "member")} ${already === 1 ? "has" : "have"} been sent this one already, and will not be sent it again.`}
      </p>
      <p class="numbers__preview" data-typed>${words}</p>
      ${!unsendable &&
      (due > 0
        ? html`<form class="form" method="post" action="/p/${post.id}/text">
            ${csrfField(session)}
            <p>${plural(due, "member")} ${due === 1 ? "is" : "are"} to be sent it.</p>
            <div class="compose__actions">
              <button class="button" type="submit" data-confirm="Send this text? It cannot be taken back.">Send</button>
              <a class="compose__cancel" href="/p/${post.id}">Cancel</a>
            </div>
          </form>`
        : html`<p class="empty empty--notes">Nobody who has not been sent it is to be told of it.</p>`)}
      <p class="hint"><a href="/invitations/texts#words">Change what the text says</a></p>
    `,
  });
}
