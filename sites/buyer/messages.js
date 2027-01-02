// Ready-written messages that a person can send from their own WhatsApp. This page sends nothing:
// a link opens WhatsApp with the words in place, and the person presses send, or does not.
import { brief, h, money } from "./parts.js";

const link = (text, phone) => `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(text)}`;
export const whatsApp = (label, text, { phone = null, primary = false } = {}) => h("a", { class: `button whatsapp${primary ? " primary" : ""}`, href: link(text, phone), target: "_blank", rel: "noopener" }, label);

const goods = (item, { quantity }) => `${quantity} ${item.unit} of ${item.name}`;
export const askPrice = (item, response) => `Hello. What is your price for ${goods(item, response)}, delivered? And how many days will it take? This is only a question about the price. It is not an order.`;
export const sendOrder = ({ company, item, approval, quote }) => [
  `Hello. Please supply ${goods(item, approval.response)} to ${company.name}.`,
  quote ? `Agreed price: ${money(company, quote.total)} in total, delivered in ${quote.leadTimeDays} ${quote.leadTimeDays === 1 ? "day" : "days"}.` : "Please confirm the price before you send them.",
  `Approved by ${approval.name}, ${approval.role}. Please write the quantity on your delivery note.`,
].join("\n");

/** What needs the owner, most urgent first. */
export function morningList({ session, when, needs, address }) {
  const { company, live } = session;
  const itemOf = ({ item }) => company.items.find(({ id }) => id === item);
  return [
    `*${company.name}*, ${when(session.stamp(session.now))}${live ? "" : "\nMADE-UP SAMPLE COMPANY"}`,
    needs.length ? needs.map((result, index) => `${index + 1}. ${itemOf(result).name}: ${brief(company, itemOf(result), result)}`).join("\n") : "Nothing needs you right now.",
    address,
  ].join("\n\n");
}

/** A daily reminder in the person's own Google Calendar, from tomorrow at 7. */
export function reminder({ name, address }, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("");
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: `Walk the floor: ${name}`, details: `See what needs you today: ${address}`, dates: `${date}T070000/${date}T071000`, recur: "RRULE:FREQ=DAILY" })}`;
}
