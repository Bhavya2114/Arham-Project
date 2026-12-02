import mongoose from 'mongoose';
import { MaterialConsumption } from '../models/MaterialConsumption';
import { MaterialReturn } from '../models/MaterialReturn';
import { Project } from '../models/Project';
import { Product } from '../models/Product';
import { User } from '../models/User';
import { roundQty, roundStoredStock } from '../utils/stockQty';
import { CreateMaterialReturnInput } from '../validators/materialReturn.validator';
import {
  PROJECT_GST_RATE,
  PROJECT_GST_MULTIPLIER,
  roundToTwo,
  getFixedBillingRate,
} from '../constants/projectGst.constants';

const httpError = (message: string, statusCode: number) => {
  const error = new Error(message);
  (error as any).statusCode = statusCode;
  return error;
};

/** How much of one issue can still go back: not already returned and not already invoiced */
export const returnableQuantity = (mc: { quantity?: number; returnedQuantity?: number; billedQuantity?: number }) =>
  Math.max(0, roundQty(Number(mc.quantity || 0) - Number(mc.returnedQuantity || 0) - Number(mc.billedQuantity || 0)));

export interface ReturnChunk {
  consumption: any;
  quantity: number;
  actualCostPrice: number;
  actualCostTotal: number;
  inputGst: number;
  valueIncludingGST: number;
}

/**
 * Splits a returned quantity over the project's issues of one product, newest issue first
 * (leftover is most likely from the latest delivery). Each part is valued at the cost price
 * of the issue it comes from. Throws if more is asked than can be returned.
 */
export const planReturnAllocation = (issues: any[], requested: number): ReturnChunk[] => {
  const quantity = roundQty(requested);
  const sorted = [...issues].sort((a, b) => {
    const d = new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime();
    if (d !== 0) return d;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  const available = roundQty(sorted.reduce((s, mc) => s + returnableQuantity(mc), 0));
  if (quantity > available) {
    throw httpError(
      available > 0
        ? `Only ${available} can be transferred (issued minus already transferred and invoiced).`
        : 'Nothing left to transfer for this material.',
      400
    );
  }

  const chunks: ReturnChunk[] = [];
  let left = roundQty(quantity);
  for (const mc of sorted) {
    if (left <= 0) break;
    const take = Math.min(returnableQuantity(mc), left);
    if (take <= 0) continue;
    left = roundQty(left - take);
    const actualCostPrice = Number(mc.actualCostPrice || 0);
    const actualCostTotal = roundToTwo(take * actualCostPrice);
    const inputGst = roundToTwo(actualCostTotal * PROJECT_GST_MULTIPLIER);
    chunks.push({
      consumption: mc,
      quantity: take,
      actualCostPrice,
      actualCostTotal,
      inputGst,
      valueIncludingGST: roundToTwo(actualCostTotal + inputGst),
    });
  }
  return chunks;
};

export const mapMaterialReturnResponse = (r: any) => ({
  id: r._id ? r._id.toString() : r.id,
  projectId: r.project?.toString(),
  productId: r.product?.toString(),
  productName: r.productName,
  sku: r.sku,
  unit: r.unit,
  quantity: Number(r.quantity),
  actualCostPrice: Number(r.actualCostPrice || 0),
  actualCostTotal: Number(r.actualCostTotal || 0),
  inputGst: Number(r.inputGst || 0),
  valueIncludingGST: Number(r.valueIncludingGST || 0),
  sourceConsumptionId: r.sourceConsumption?.toString(),
  destinationType: r.destinationType,
  destinationProject: r.destinationProject
    ? {
        id: r.destinationProject.toString(),
        projectCode: r.destinationProjectCode,
        name: r.destinationProjectName,
      }
    : undefined,
  destinationConsumptionId: r.destinationConsumption?.toString(),
  returnDate: r.returnDate,
  returnedBy:
    r.returnedBy && typeof r.returnedBy === 'object' && r.returnedBy.name
      ? { id: r.returnedBy._id?.toString(), name: r.returnedBy.name }
      : undefined,
  createdAt: r.createdAt,
});

export const getMaterialReturnsByProject = async (projectId: string): Promise<any[]> => {
  if (!mongoose.Types.ObjectId.isValid(projectId)) throw httpError('Invalid project ID format', 400);
  const items = await MaterialReturn.find({ project: new mongoose.Types.ObjectId(projectId) })
    .populate('returnedBy', 'name')
    .sort({ returnDate: -1, createdAt: -1 })
    .lean();
  return items.map(mapMaterialReturnResponse);
};

/** Totals of everything returned from a project, in one aggregate (cloud DB: few round trips) */
export const getProjectReturnTotals = async (projectId: mongoose.Types.ObjectId) => {
  const agg = await MaterialReturn.aggregate([
    { $match: { project: projectId } },
    {
      $group: {
        _id: null,
        cost: { $sum: '$actualCostTotal' },
        gst: { $sum: '$inputGst' },
        value: { $sum: '$valueIncludingGST' },
        count: { $sum: 1 },
        products: { $addToSet: '$product' },
      },
    },
  ]);
  const t = agg[0];
  return {
    returnedMaterialCost: roundToTwo(Number(t?.cost || 0)),
    returnedInputGst: roundToTwo(Number(t?.gst || 0)),
    returnedMaterialValueIncludingGST: roundToTwo(Number(t?.value || 0)),
    returnCount: Number(t?.count || 0),
    returnedItemCount: t?.products ? t.products.length : 0,
  };
};

/**
 * Sends leftover material back from a project, either to the store (adds stock) or to another
 * active project (recorded there as a normal issue at the same cost price, no stock change).
 * The source project's material cost goes down by the returned value. No undo.
 */
export const createMaterialReturn = async (input: CreateMaterialReturnInput, userId: string) => {
  if (!userId) throw httpError('User authentication required', 401);
  const user = await User.findById(userId).select('_id').lean();
  if (!user) throw httpError('Authenticated user not found. Please log in again.', 401);

  if (!mongoose.Types.ObjectId.isValid(input.project)) throw httpError('Invalid project ID format', 400);
  if (!mongoose.Types.ObjectId.isValid(input.product)) throw httpError('Invalid product ID format', 400);

  const quantity = roundQty(Number(input.quantity));
  if (!(quantity > 0)) throw httpError('Quantity must be greater than 0', 400);

  const projectId = new mongoose.Types.ObjectId(input.project);
  const productId = new mongoose.Types.ObjectId(input.product);

  let destProject: any = null;
  if (input.destination === 'PROJECT') {
    if (!input.destinationProject || !mongoose.Types.ObjectId.isValid(input.destinationProject)) {
      throw httpError('Choose the project to transfer the material to', 400);
    }
    if (input.destinationProject === input.project) {
      throw httpError('Choose a different project to transfer the material to', 400);
    }
  }

  const [project, product, issues, dest] = await Promise.all([
    Project.findById(projectId).select('name projectCode status startDate').lean(),
    Product.findById(productId).select('_id name').lean(),
    MaterialConsumption.find({ project: projectId, product: productId }).lean(),
    input.destination === 'PROJECT'
      ? Project.findById(input.destinationProject).select('name projectCode status').lean()
      : Promise.resolve(null),
  ]);

  if (!project) throw httpError('Project not found', 404);
  if (!product) throw httpError('Product not found', 404);
  if (issues.length === 0) throw httpError('This material was never issued to this project', 400);

  if (input.destination === 'PROJECT') {
    destProject = dest;
    if (!destProject) throw httpError('Destination project not found', 404);
    if (destProject.status === 'COMPLETED' || destProject.status === 'CANCELLED') {
      throw httpError(`Cannot transfer material to a ${destProject.status} project`, 400);
    }
  }

  const chunks = planReturnAllocation(issues, quantity);

  const rawDate = input.returnDate ? new Date(input.returnDate) : new Date();
  const returnDate = !isNaN(rawDate.getTime()) ? rawDate : new Date();

  // Any date from the project start onwards (after completion is fine), compared as IST calendar dates
  const istKey = (d: Date) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10);
  if ((project as any).startDate && istKey(returnDate) < istKey((project as any).startDate)) {
    const [y, m, d] = istKey((project as any).startDate).split('-');
    throw httpError(`The transfer date can't be before the project start (${d}/${m}/${y})`, 400);
  }
  if (istKey(returnDate) > istKey(new Date())) {
    throw httpError("The transfer date can't be in the future", 400);
  }

  // Reserve the quantities on each source issue. The filter re-checks what is left, so two
  // returns at the same moment can't both take the same leftover.
  const reserved: ReturnChunk[] = [];
  const createdConsumptionIds: mongoose.Types.ObjectId[] = [];
  let stockAdded = false;

  const rollback = async () => {
    if (reserved.length > 0) {
      await MaterialConsumption.bulkWrite(
        reserved.map((c) => ({
          updateOne: {
            filter: { _id: c.consumption._id },
            update: { $inc: { returnedQuantity: -c.quantity } },
          },
        })) as any
      );
    }
    if (createdConsumptionIds.length > 0) {
      await MaterialConsumption.deleteMany({ _id: { $in: createdConsumptionIds } });
    }
    if (stockAdded) {
      await Product.updateOne({ _id: productId }, { $inc: { currentStock: -quantity } });
      await roundStoredStock([productId]);
    }
  };

  try {
    for (const c of chunks) {
      const updated = await MaterialConsumption.findOneAndUpdate(
        {
          _id: c.consumption._id,
          $expr: {
            $gte: [
              {
                $subtract: [
                  '$quantity',
                  { $add: [{ $ifNull: ['$returnedQuantity', 0] }, { $ifNull: ['$billedQuantity', 0] }] },
                ],
              },
              c.quantity - 0.0005,
            ],
          },
        },
        { $inc: { returnedQuantity: c.quantity } },
        { returnDocument: 'after' }
      );
      if (!updated) {
        throw httpError('This material changed while you were returning it. Refresh and try again.', 409);
      }
      reserved.push(c);
    }

    let destIds: (mongoose.Types.ObjectId | undefined)[] = chunks.map(() => undefined);

    if (input.destination === 'INVENTORY') {
      await Product.updateOne({ _id: productId }, { $inc: { currentStock: quantity } });
      stockAdded = true;
      await roundStoredStock([productId]);
    } else {
      // Recorded on the other project as a normal issue, at the original cost price
      const docs = await MaterialConsumption.insertMany(
        chunks.map((c) => {
          const mc = c.consumption;
          const billingPrice = getFixedBillingRate(c.actualCostPrice);
          return {
            project: destProject._id,
            product: productId,
            productName: mc.productName,
            sku: mc.sku,
            quantity: c.quantity,
            unit: mc.unit,
            actualCostPrice: c.actualCostPrice,
            billingPrice,
            actualCostTotal: c.actualCostTotal,
            billingTotal: roundToTwo(c.quantity * billingPrice),
            gstRate: PROJECT_GST_RATE,
            inputGst: c.inputGst,
            issuedMaterialValueIncludingGST: c.valueIncludingGST,
            supplierInvoiceTotal: c.valueIncludingGST,
            issueDate: returnDate,
            issuedBy: user._id,
            notes: `Leftover from ${project.projectCode} ${project.name}`.trim(),
            transferredFrom: { project: project._id, projectCode: project.projectCode, projectName: project.name },
          };
        })
      );
      docs.forEach((d) => createdConsumptionIds.push(d._id as mongoose.Types.ObjectId));
      destIds = docs.map((d) => d._id as mongoose.Types.ObjectId);
    }

    const returns = await MaterialReturn.insertMany(
      chunks.map((c, i) => ({
        project: project._id,
        product: productId,
        productName: c.consumption.productName,
        sku: c.consumption.sku,
        unit: c.consumption.unit,
        quantity: c.quantity,
        actualCostPrice: c.actualCostPrice,
        actualCostTotal: c.actualCostTotal,
        inputGst: c.inputGst,
        valueIncludingGST: c.valueIncludingGST,
        sourceConsumption: c.consumption._id,
        destinationType: input.destination,
        destinationProject: destProject?._id,
        destinationProjectCode: destProject?.projectCode,
        destinationProjectName: destProject?.name,
        destinationConsumption: destIds[i],
        returnDate,
        returnedBy: user._id,
      }))
    );

    const mapped = returns.map((r) => mapMaterialReturnResponse(r.toObject()));
    return {
      returns: mapped,
      quantity,
      actualCostTotal: roundToTwo(chunks.reduce((s, c) => s + c.actualCostTotal, 0)),
      destinationType: input.destination,
      destinationProject: destProject
        ? { id: destProject._id.toString(), name: destProject.name, projectCode: destProject.projectCode }
        : undefined,
    };
  } catch (err) {
    await rollback().catch(() => undefined);
    throw err;
  }
};
