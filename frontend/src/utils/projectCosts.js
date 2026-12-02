/**
 * Project money helpers shared by the Project Details page and the Excel project report,
 * so both always show the same numbers.
 */
import { PROJECT_GST_MULTIPLIER, roundToTwo } from './projectGst.constants.js';
import { toApiDateFormat } from './dateUtils.js';

const capitalise = (text) => (text ? text.trim().charAt(0).toUpperCase() + text.trim().slice(1) : '');

export const CATEGORY_SHORT = {
  TRANSPORT: 'Transport',
  LABOUR: 'Labour',
  MACHINERY_RENTAL: 'Machinery rental',
  LOADING_UNLOADING: 'Loading',
  SITE_EXPENSE: 'Site expense',
  MISCELLANEOUS: 'Misc',
  OTHER: 'Other',
};
export const categoryLabel = (cat) => CATEGORY_SHORT[cat] || capitalise((cat || '').replace(/_/g, ' ').toLowerCase());

// Each issue's money split, falling back to the fixed 18% rule for older records
export const materialLine = (m) => {
  const cost = m.actualCostTotal !== undefined ? Number(m.actualCostTotal) : Number(m.quantity) * Number(m.actualCostPrice || 0);
  const gst = m.inputGst != null ? Number(m.inputGst) : roundToTwo(cost * PROJECT_GST_MULTIPLIER);
  const value = m.issuedMaterialValueIncludingGST != null ? Number(m.issuedMaterialValueIncludingGST) : roundToTwo(cost + gst);
  return { ...m, cost, gst, value, dateKey: toApiDateFormat(m.issueDate) || '' };
};

// Quantities are kept to 3 decimals (same as backend stockQty)
const roundQty = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// How much of one issue can still be returned: not already returned and not already invoiced
export const returnableQty = (m) =>
  m.returnableQuantity !== undefined
    ? Number(m.returnableQuantity)
    : Math.max(0, roundQty(Number(m.quantity || 0) - Number(m.returnedQuantity || 0) - Number(m.billedQuantity || 0)));

/**
 * Value of a return, split over the issues of one material newest first, each at its own
 * issue price. Mirrors planReturnAllocation in backend/src/services/materialReturn.service.ts.
 */
export const planReturnValue = (issues, quantity) => {
  const sorted = [...issues].sort(
    (a, b) =>
      new Date(b.issueDate) - new Date(a.issueDate) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  let left = roundQty(quantity);
  let cost = 0;
  let gst = 0;
  for (const m of sorted) {
    if (left <= 0) break;
    const take = Math.min(returnableQty(m), left);
    if (take <= 0) continue;
    left = roundQty(left - take);
    const lineCost = roundToTwo(take * Number(m.actualCostPrice || 0));
    cost += lineCost;
    gst += roundToTwo(lineCost * PROJECT_GST_MULTIPLIER);
  }
  cost = roundToTwo(cost);
  gst = roundToTwo(gst);
  return { cost, gst, value: roundToTwo(cost + gst) };
};

// One returned line, in the same shape as materialLine (amounts are what comes off the project)
export const returnLine = (r) => ({
  ...r,
  cost: Number(r.actualCostTotal || 0),
  gst: Number(r.inputGst || 0),
  value: Number(r.valueIncludingGST || 0),
  dateKey: toApiDateFormat(r.returnDate) || '',
});

export const returnDestinationLabel = (r) =>
  r.destinationType === 'PROJECT'
    ? `Transferred to ${[r.destinationProject?.projectCode, r.destinationProject?.name].filter(Boolean).join(' ') || 'another project'}`
    : 'Transferred back to inventory';

// Wages / contract amounts earned so far, as returned by /projects/:id/labours
export const sumLabourEarned = (labours) => labours.reduce((sum, l) => sum + (Number(l.totalEarned) || 0), 0);

// Labour cost = wages earned so far (same numbers as the Labour tab), so Overview
// is right even when the backend total is older
export const projectBudgetFigures = (project, profitability, labours) => {
  const labourCost = sumLabourEarned(labours);
  const budget = profitability
    ? profitability.projectBudget !== undefined ? profitability.projectBudget : project?.budget || 0
    : 0;
  const materialCost = profitability?.totalMaterialCost || 0;
  const expenseCost = profitability?.totalProjectExpenses || 0;
  const totalSpent = roundToTwo(materialCost + expenseCost + labourCost);
  const remaining = roundToTwo(budget - totalSpent);
  const marginLeft = budget > 0 ? roundToTwo((remaining / budget) * 100) : 0;
  return { budget, materialCost, expenseCost, labourCost, totalSpent, remaining, marginLeft };
};
