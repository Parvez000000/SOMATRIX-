/** Money is stored as integer paise and shown as "Rs. 1,250" (Indian digit grouping, with a
 * no-break space so the amount never wraps away from "Rs."). */
export function formatRupees(paise: number): string {
  if (!Number.isInteger(paise)) throw new TypeError("paise must be an integer");
  const rupees = paise / 100;
  const text = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
  return `Rs.\u00a0${text}`;
}
