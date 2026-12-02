import request from 'supertest';
import app from '../../src/app';
import { getAuthToken } from '../helpers/auth.helper';
import { Product } from '../../src/models/Product';
import { MaterialConsumption } from '../../src/models/MaterialConsumption';
import { planReturnAllocation } from '../../src/services/materialReturn.service';

describe('planReturnAllocation (pure)', () => {
  const issues = [
    { _id: 'a', quantity: 10, actualCostPrice: 100, issueDate: '2026-11-01', returnedQuantity: 0, billedQuantity: 0 },
    { _id: 'b', quantity: 5, actualCostPrice: 120, issueDate: '2026-11-10', returnedQuantity: 0, billedQuantity: 0 },
  ];

  it('takes from the newest issue first, valued at each issue price', () => {
    const chunks = planReturnAllocation(issues, 8);
    expect(chunks.map((c) => [c.consumption._id, c.quantity, c.actualCostTotal])).toEqual([
      ['b', 5, 600],
      ['a', 3, 300],
    ]);
    expect(chunks[0].inputGst).toBe(108);
    expect(chunks[0].valueIncludingGST).toBe(708);
  });

  it('skips quantity already returned or invoiced', () => {
    const used = [
      { ...issues[0], billedQuantity: 4 },
      { ...issues[1], returnedQuantity: 5 },
    ];
    expect(() => planReturnAllocation(used, 7)).toThrow('Only 6 can be transferred');
    const chunks = planReturnAllocation(used, 6);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].consumption._id).toBe('a');
  });

  it('handles decimal quantities without float noise', () => {
    const chunks = planReturnAllocation([{ ...issues[0], quantity: 0.3 }], 0.1 + 0.2);
    expect(chunks[0].quantity).toBe(0.3);
  });
});

describe('Material return API', () => {
  let adminToken: string;
  let salesToken: string;
  let projectA: string;
  let projectB: string;
  let completedProject: string;
  let productId: string;

  const makeProject = async (suffix: string, status: string, budget = 100000) => {
    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        projectCode: `RET-${suffix}-${Date.now()}`,
        name: `Return test ${suffix}`,
        siteAddress: 'Pune',
        startDate: '2026-06-01',
        status,
        budget,
      });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };

  const issue = async (quantity: number, issueDate: string) => {
    const res = await request(app)
      .post('/api/material-consumptions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ project: projectA, product: productId, quantity, issueDate });
    expect(res.status).toBe(201);
    return res.body.data;
  };

  const ret = (body: Record<string, unknown>, token = adminToken) =>
    request(app)
      .post('/api/material-consumptions/returns')
      .set('Authorization', `Bearer ${token}`)
      .send({ project: projectA, product: productId, ...body });

  const profit = async (projectId: string) =>
    (await request(app).get(`/api/projects/${projectId}/profitability`).set('Authorization', `Bearer ${adminToken}`))
      .body.data;

  beforeAll(async () => {
    adminToken = await getAuthToken('ADMIN');
    salesToken = await getAuthToken('SALES');
    projectA = await makeProject('A', 'IN_PROGRESS');
    projectB = await makeProject('B', 'PLANNING');
    completedProject = await makeProject('C', 'COMPLETED');

    const prod = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Return Pipe ${Date.now()}`,
        sku: `RET-PIPE-${Date.now()}`,
        category: 'Pipes',
        costPrice: 100,
        gstRate: 18,
        currentStock: 200,
        unit: 'Pcs',
      });
    expect(prod.status).toBe(201);
    productId = prod.body.data.id;

    // 60 @ 100, then the price goes up and 40 more @ 150
    await issue(60, '2026-11-01');
    await Product.findByIdAndUpdate(productId, { costPrice: 150 });
    await issue(40, '2026-11-05');
    // Cost 6,000 + 6,000 = 12,000; stock 200 - 100 = 100
  });

  it('only ADMIN / WAREHOUSE can return', async () => {
    const res = await ret({ quantity: 1, destination: 'INVENTORY' }, salesToken);
    expect(res.status).toBe(403);
  });

  it('rejects more than issued minus returned', async () => {
    const res = await ret({ quantity: 101, destination: 'INVENTORY' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Only 100 can be transferred/);
  });

  it('returns to inventory: adds stock and lowers project cost at the issue price', async () => {
    const before = await profit(projectA);
    expect(before.totalMaterialCost).toBe(12000);

    const res = await ret({ quantity: 50, destination: 'INVENTORY', returnDate: '2026-11-20' });
    expect(res.status).toBe(201);
    // Newest issue first: 40 @ 150 + 10 @ 100 = 7,000
    expect(res.body.data.actualCostTotal).toBe(7000);
    expect(res.body.data.returns).toHaveLength(2);

    const prod = await Product.findById(productId);
    expect(prod?.currentStock).toBe(150);

    const after = await profit(projectA);
    expect(after.grossMaterialCost).toBe(12000);
    expect(after.returnedMaterialCost).toBe(7000);
    expect(after.totalMaterialCost).toBe(5000);
    expect(after.inputGstIssuedMaterials).toBe(900);
    expect(after.issuedMaterialValueIncludingGST).toBe(5900);
    expect(after.returnedItemCount).toBe(1);
    expect(after.actualProjectCost).toBe(5000);
    expect(after.remainingBudget).toBe(95000);
    expect(after.projectMargin).toBe(95);

    const list = await request(app)
      .get(`/api/projects/${projectA}/material-consumptions`)
      .set('Authorization', `Bearer ${adminToken}`);
    const returned = list.body.data.reduce((s: number, m: any) => s + m.returnedQuantity, 0);
    expect(returned).toBe(50);
    const unbilled = list.body.data.reduce((s: number, m: any) => s + m.unbilledQuantity, 0);
    expect(unbilled).toBe(50);
  });

  it('sends leftover to another project as a normal issue at the same price, without touching stock', async () => {
    const res = await ret({ quantity: 20, destination: 'PROJECT', destinationProject: projectB, returnDate: '2026-11-21' });
    expect(res.status).toBe(201);
    expect(res.body.data.actualCostTotal).toBe(2000); // 20 @ 100 (the older issue)

    const prod = await Product.findById(productId);
    expect(prod?.currentStock).toBe(150);

    const destList = await request(app)
      .get(`/api/projects/${projectB}/material-consumptions`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(destList.body.data).toHaveLength(1);
    expect(destList.body.data[0].quantity).toBe(20);
    expect(destList.body.data[0].actualCostPrice).toBe(100);
    expect(destList.body.data[0].transferredFrom.projectId).toBe(projectA);

    expect((await profit(projectB)).totalMaterialCost).toBe(2000);
    expect((await profit(projectA)).totalMaterialCost).toBe(3000);

    const returns = await request(app)
      .get(`/api/projects/${projectA}/material-returns`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(returns.status).toBe(200);
    expect(returns.body.data).toHaveLength(3);
    const toB = returns.body.data.find((r: any) => r.destinationType === 'PROJECT');
    expect(toB.destinationProject.id).toBe(projectB);
  });

  it('will not accept a date before the project start', async () => {
    const res = await ret({ quantity: 1, destination: 'INVENTORY', returnDate: '2026-05-31' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/before the project start \(01\/06\/2026\)/);
  });

  it('will not accept a future date', async () => {
    const res = await ret({ quantity: 1, destination: 'INVENTORY', returnDate: '2099-01-01' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/can't be in the future/);
  });

  it('will not send to a completed project or to itself', async () => {
    const done = await ret({ quantity: 1, destination: 'PROJECT', destinationProject: completedProject });
    expect(done.status).toBe(400);
    const self = await ret({ quantity: 1, destination: 'PROJECT', destinationProject: projectA });
    expect(self.status).toBe(400);
    const missing = await ret({ quantity: 1, destination: 'PROJECT' });
    expect(missing.status).toBe(400);
  });

  it('cannot return invoiced quantity, and returned quantity cannot be invoiced', async () => {
    // 30 left on the older issue; mark 25 of it as invoiced
    const older = await MaterialConsumption.findOne({ project: projectA, product: productId }).sort({ issueDate: 1 });
    await MaterialConsumption.updateOne({ _id: older!._id }, { billedQuantity: 25 });
    const res = await ret({ quantity: 6, destination: 'INVENTORY' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Only 5 can be transferred/);
    const ok = await ret({ quantity: 5, destination: 'INVENTORY' });
    expect(ok.status).toBe(201);
    const fresh = await MaterialConsumption.findById(older!._id);
    expect(fresh?.returnedQuantity).toBe(35);
    const list = await request(app)
      .get(`/api/projects/${projectA}/material-consumptions`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.body.data.every((m: any) => m.unbilledQuantity === 0)).toBe(true);
  });
});
