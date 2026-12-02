import mongoose, { Schema, Document } from 'mongoose';

export type MaterialReturnDestination = 'INVENTORY' | 'PROJECT';

/**
 * Leftover material sent back from a project site. One record per original issue it was taken
 * from, so each part keeps the cost price it was issued at.
 */
export interface IMaterialReturn extends Document {
  project: mongoose.Types.ObjectId;
  product: mongoose.Types.ObjectId;
  productName: string;
  sku: string;
  unit: string;
  quantity: number;
  actualCostPrice: number;
  actualCostTotal: number;
  inputGst: number;
  valueIncludingGST: number;
  sourceConsumption: mongoose.Types.ObjectId;
  destinationType: MaterialReturnDestination;
  destinationProject?: mongoose.Types.ObjectId;
  destinationProjectCode?: string;
  destinationProjectName?: string;
  destinationConsumption?: mongoose.Types.ObjectId;
  returnDate: Date;
  returnedBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const materialReturnSchema = new Schema<IMaterialReturn>(
  {
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    productName: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    unit: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: [0.0001, 'Quantity must be greater than 0'] },
    actualCostPrice: { type: Number, required: true, min: 0 },
    actualCostTotal: { type: Number, required: true, min: 0 },
    inputGst: { type: Number, required: true, min: 0 },
    valueIncludingGST: { type: Number, required: true, min: 0 },
    sourceConsumption: { type: Schema.Types.ObjectId, ref: 'MaterialConsumption', required: true, index: true },
    destinationType: { type: String, enum: ['INVENTORY', 'PROJECT'], required: true },
    destinationProject: { type: Schema.Types.ObjectId, ref: 'Project' },
    destinationProjectCode: { type: String, trim: true },
    destinationProjectName: { type: String, trim: true },
    destinationConsumption: { type: Schema.Types.ObjectId, ref: 'MaterialConsumption' },
    returnDate: { type: Date, default: Date.now, index: true },
    returnedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : ret.id;
        delete ret._id;
        delete ret.__v;
      },
    },
  }
);

materialReturnSchema.index({ project: 1, returnDate: -1 });

export const MaterialReturn = mongoose.model<IMaterialReturn>('MaterialReturn', materialReturnSchema);
