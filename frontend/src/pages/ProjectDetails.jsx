import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import axiosInstance from '../utils/api';
import { useToast } from '../context/ToastContext';
import { getErrorMessage } from '../utils/apiError';
import { formatDateToIndian, formatDateShortMonth, formatDateRange, toApiDateFormat } from '../utils/dateUtils';
import { PROJECT_GST_RATE, PROJECT_GST_MULTIPLIER, roundToTwo } from '../utils/projectGst.constants';
import { FaArrowLeft, FaEdit, FaPlus, FaTimes, FaSpinner, FaReceipt, FaExclamationTriangle, FaCheck } from 'react-icons/fa';
import { LuChevronDown, LuMapPin, LuCalendarDays, LuWallet, LuUser, LuStickyNote } from 'react-icons/lu';
import LabourFormModal from '../components/LabourFormModal';
import AssignLabourModal from '../components/AssignLabourModal';
import StopDateModal from '../components/StopDateModal';
import FilterSelect from '../components/FilterSelect';
import IndianDateInput from '../components/IndianDateInput';
import ProjectFormModal from '../components/ProjectFormModal';
import LabourPaymentModal from '../components/LabourPaymentModal';
import ConfirmationModal from '../components/ConfirmationModal';
import { stopLabour, updateContractAssignment } from '../utils/labourService';
import { useAuth } from '../context/AuthContext';
import {
  categoryLabel,
  materialLine,
  sumLabourEarned,
  projectBudgetFigures,
  returnableQty,
  planReturnValue,
  returnLine,
  returnDestinationLabel,
} from '../utils/projectCosts';

const BADGE = {
  green: 'bg-[#22C55E]/10 text-[#4ADE80] border-[#22C55E]/40',
  grey: 'bg-[#908C84]/10 text-[#B8B4AC] border-[#908C84]/40',
  blue: 'bg-[#60A5FA]/10 text-[#93C5FD] border-[#60A5FA]/40',
  amber: 'bg-[#FFB82E]/10 text-[#FFC14D] border-[#FFB82E]/40',
  purple: 'bg-[#A78BFA]/10 text-[#C4B5FD] border-[#A78BFA]/40',
  red: 'bg-[#F87171]/10 text-[#FCA5A5] border-[#F87171]/40',
};

const STATUS_BADGES = {
  PLANNING: { label: 'Planning', cls: BADGE.blue },
  IN_PROGRESS: { label: 'In progress', cls: BADGE.green },
  ON_HOLD: { label: 'On hold', cls: BADGE.amber },
  COMPLETED: { label: 'Completed', cls: BADGE.purple },
  CANCELLED: { label: 'Cancelled', cls: BADGE.red },
};

const capitalise = (text) => (text ? text.trim().charAt(0).toUpperCase() + text.trim().slice(1) : '');

// Cards show whole rupees; tables keep paise
const formatRupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const formatPaise = (n) => {
  const v = Number(n) || 0;
  // A day with only returns has a minus total: show "−₹2,700.00", not "₹-2,700.00"
  const text = `₹${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return v < -0.004 ? `−${text}` : text;
};

const SectionHead = ({ title, subtitle, actionLabel, onAction, disabled, disabledTitle, secondaryActionLabel, onSecondaryAction }) => (
  <div className="flex items-start justify-between gap-4">
    <div>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>
    </div>
    <div className="flex items-center gap-2 shrink-0">
    {secondaryActionLabel && (
      <button
        type="button"
        disabled={disabled}
        onClick={onSecondaryAction}
        title={disabled ? disabledTitle : secondaryActionLabel}
        className="px-3 py-1.5 rounded-lg text-xs bg-[#FFB82E]/10 text-[#FFC14D] border border-[#FFB82E]/30 hover:bg-[#FFB82E]/20 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <FaPlus className="text-[10px]" />
        {secondaryActionLabel}
      </button>
    )}
    {actionLabel && (
      <button
        type="button"
        disabled={disabled}
        onClick={onAction}
        title={disabled ? disabledTitle : actionLabel}
        className="px-3 py-1.5 rounded-lg text-xs bg-[#FFB82E]/10 text-[#FFC14D] border border-[#FFB82E]/30 hover:bg-[#FFB82E]/20 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <FaPlus className="text-[10px]" />
        {actionLabel}
      </button>
    )}
    </div>
  </div>
);

// One-line summary card: label on the left, value on the right
const MiniCard = ({ label, value, note, valueClass = 'text-slate-900' }) => (
  <div className="px-4 py-3 rounded-xl border border-gray-200 bg-white flex items-center justify-between gap-3">
    <span className="text-xs text-gray-400 truncate">{label}</span>
    <span className="flex items-baseline gap-1.5 shrink-0">
      <span className={`text-base font-semibold font-mono ${valueClass}`}>{value}</span>
      {note && <span className="text-[11px] text-gray-400">{note}</span>}
    </span>
  </div>
);

const EmptyLine = ({ children }) => (
  <p className="py-8 text-center text-sm text-gray-400 bg-white border border-gray-200 rounded-2xl">{children}</p>
);

const EXPENSE_CATEGORIES = [
  { value: 'TRANSPORT', label: 'Transport / Freight' },
  { value: 'LABOUR', label: 'Labour / Manpower' },
  { value: 'MACHINERY_RENTAL', label: 'Machinery / Equipment Rental' },
  { value: 'LOADING_UNLOADING', label: 'Loading / Unloading' },
  { value: 'SITE_EXPENSE', label: 'Site / Operational Expense' },
  { value: 'MISCELLANEOUS', label: 'Miscellaneous' },
  { value: 'OTHER', label: 'Other Expenses' },
];


const ProjectDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { user } = useAuth();
  const canManageLabour = !user?.role || user?.role === 'ADMIN' || user?.role === 'SALES';
  const canDeleteExpense = user?.role === 'ADMIN';
  const canReturnMaterial = !user?.role || user?.role === 'ADMIN' || user?.role === 'WAREHOUSE';

  const [project, setProject] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [materialReturns, setMaterialReturns] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [labours, setLabours] = useState([]);
  const [profitability, setProfitability] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Labour Modal States (Phase 10)
  const [isAssignLabourModalOpen, setIsAssignLabourModalOpen] = useState(false);
  const [assignKind, setAssignKind] = useState('LABOUR'); // 'LABOUR' | 'CONTRACTOR'
  // Contractor rows: stop on this project only, and edit area / rate
  const [contractorToStop, setContractorToStop] = useState(null);
  const [isStoppingContractor, setIsStoppingContractor] = useState(false);
  const [contractToEdit, setContractToEdit] = useState(null);
  const [contractForm, setContractForm] = useState({ areaSqFt: '', ratePerSqFt: '' });
  const [contractFormError, setContractFormError] = useState('');
  const [isSavingContract, setIsSavingContract] = useState(false);
  const [isLabourModalOpen, setIsLabourModalOpen] = useState(false);
  const [labourModalMode, setLabourModalMode] = useState('edit');
  const [activeLabour, setActiveLabour] = useState(null);
  const [isStopModalOpen, setIsStopModalOpen] = useState(false);
  const [labourToStop, setLabourToStop] = useState(null);
  const [isStopping, setIsStopping] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentLabour, setPaymentLabour] = useState(null);

  const [activeTab, setActiveTab] = useState(location.state?.tab || 'overview');
  const [materialView, setMaterialView] = useState('material');
  const [expandedDates, setExpandedDates] = useState(() => new Set());
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Material Issue Modal State
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false);
  const [submittingMaterial, setSubmittingMaterial] = useState(false);
  const [materialModalError, setMaterialModalError] = useState(null);

  // Several materials can be issued together; they share one issue date
  const newIssueLine = () => ({ key: `${Date.now()}-${Math.random()}`, productId: '', quantity: '' });
  const [issueLines, setIssueLines] = useState(() => [newIssueLine()]);
  const [issueDate, setIssueDate] = useState(() => toApiDateFormat(new Date()));

  const openIssueModal = () => {
    setIssueLines([newIssueLine()]);
    setIssueDate(toApiDateFormat(new Date()));
    setMaterialModalError(null);
    setIsMaterialModalOpen(true);
  };

  // Return leftover material (By material row → popup → confirm)
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnForm, setReturnForm] = useState({ quantity: '', destination: 'INVENTORY', destinationProject: '', returnDate: '' });
  const [returnError, setReturnError] = useState(null);
  const [isReturnConfirmOpen, setIsReturnConfirmOpen] = useState(false);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [otherProjects, setOtherProjects] = useState(null);

  const openReturnModal = (group) => {
    setReturnTarget(group);
    const today = toApiDateFormat(new Date());
    const startKey = project?.startDate ? toApiDateFormat(project.startDate) : '';
    setReturnForm({
      quantity: '',
      destination: 'INVENTORY',
      destinationProject: '',
      returnDate: startKey && today < startKey ? startKey : today,
    });
    setReturnError(null);
    if (otherProjects === null) {
      axiosInstance
        .get('/projects')
        .then((res) => setOtherProjects(res.data.data || []))
        .catch(() => setOtherProjects([]));
    }
  };

  const closeReturnModal = () => {
    if (submittingReturn) return;
    setReturnTarget(null);
    setIsReturnConfirmOpen(false);
  };

  const updateReturnForm = (changes) => {
    setReturnForm((prev) => ({ ...prev, ...changes }));
    setReturnError(null);
  };

  // Checks the popup, then asks for confirmation (a return can't be undone)
  const handleReturnReview = (e) => {
    e.preventDefault();
    if (!returnTarget) return;
    const qty = Number(returnForm.quantity);
    if (!returnForm.quantity || isNaN(qty) || qty <= 0) {
      setReturnError('Enter the quantity to transfer.');
      return;
    }
    if (qty > returnTarget.returnable) {
      setReturnError(`Only ${Number(roundToTwo(returnTarget.returnable))} ${returnTarget.unit || ''} can be transferred.`);
      return;
    }
    const startKey = project?.startDate ? toApiDateFormat(project.startDate) : '';
    const dateKey = returnForm.returnDate ? toApiDateFormat(returnForm.returnDate) : '';
    if (!dateKey) {
      setReturnError('Choose the transfer date.');
      return;
    }
    if (startKey && dateKey < startKey) {
      setReturnError(`The date can't be before the project start (${formatDateToIndian(project.startDate)}).`);
      return;
    }
    if (dateKey > toApiDateFormat(new Date())) {
      setReturnError("The date can't be in the future.");
      return;
    }
    if (returnForm.destination === 'PROJECT' && !returnForm.destinationProject) {
      setReturnError('Choose the project to transfer it to.');
      return;
    }
    setIsReturnConfirmOpen(true);
  };

  const handleConfirmReturn = async () => {
    if (!returnTarget) return;
    setSubmittingReturn(true);
    try {
      await axiosInstance.post('/material-consumptions/returns', {
        project: id,
        product: returnTarget.productId,
        quantity: Number(returnForm.quantity),
        destination: returnForm.destination,
        destinationProject: returnForm.destination === 'PROJECT' ? returnForm.destinationProject : undefined,
        returnDate: returnForm.returnDate ? toApiDateFormat(returnForm.returnDate) : undefined,
      });
      toast.success(returnForm.destination === 'PROJECT' ? 'Material transferred to the other project.' : 'Material transferred back to inventory.');
      setIsReturnConfirmOpen(false);
      setReturnTarget(null);
      fetchData();
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to transfer material.');
      setIsReturnConfirmOpen(false);
      setReturnError(msg);
      toast.error(msg);
    } finally {
      setSubmittingReturn(false);
    }
  };

  // Delete expense state
  const [expenseToDelete, setExpenseToDelete] = useState(null);
  const [isDeletingExpense, setIsDeletingExpense] = useState(false);

  // Expense Modal State
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [submittingExpense, setSubmittingExpense] = useState(false);
  const [expenseModalError, setExpenseModalError] = useState(null);

  const [expenseForm, setExpenseForm] = useState({
    category: 'TRANSPORT',
    description: '',
    amount: '',
    expenseDate: toApiDateFormat(new Date()),
    vendorName: '',
    billNumber: '',
    notes: '',
  });

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, matRes, expRes, profRes, prodRes, labRes, retRes] = await Promise.all([
        axiosInstance.get(`/projects/${id}`),
        axiosInstance.get(`/projects/${id}/material-consumptions`),
        axiosInstance.get(`/projects/${id}/expenses`),
        axiosInstance.get(`/projects/${id}/profitability`),
        axiosInstance.get('/products'),
        axiosInstance.get(`/projects/${id}/labours`),
        // Older backends have no returns yet; show the page without them
        axiosInstance.get(`/projects/${id}/material-returns`).catch(() => ({ data: { data: [] } })),
      ]);

      setProject(projRes.data.data);
      setMaterials(matRes.data.data || []);
      setMaterialReturns(retRes.data?.data || []);
      setExpenses(expRes.data.data || []);
      setProfitability(profRes.data.data);
      setProducts(prodRes.data.data || []);
      setLabours(labRes.data?.data || []);
    } catch (err) {
      console.error('Error loading project details:', err);
      setError(getErrorMessage(err, 'Failed to load project details.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id && id !== 'new') {
      fetchData();
    }
  }, [id]);

  // Material Handlers
  const findProduct = (pId) => products.find((p) => (p.id || p._id) === pId) || null;

  const updateIssueLine = (key, changes) => {
    setIssueLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...changes } : l)));
    setMaterialModalError(null);
  };

  const handleIssueSubmit = async (e) => {
    e.preventDefault();
    setMaterialModalError(null);

    const lines = issueLines.filter((l) => l.productId);
    if (lines.length === 0) {
      setMaterialModalError('Choose at least one material.');
      return;
    }
    for (const l of lines) {
      const prod = findProduct(l.productId);
      const qty = Number(l.quantity);
      if (!prod) continue;
      if (isNaN(qty) || qty <= 0) {
        setMaterialModalError(`Enter a quantity for ${prod.name}.`);
        return;
      }
      if (qty > prod.currentStock) {
        setMaterialModalError(`Not enough ${prod.name}. Only ${prod.currentStock} ${prod.unit || 'pcs'} in stock.`);
        return;
      }
    }

    setSubmittingMaterial(true);
    // One request per material; rows that went through are dropped so a retry only sends the rest
    let issued = 0;
    try {
      for (const l of lines) {
        await axiosInstance.post('/material-consumptions', {
          project: id,
          product: l.productId,
          quantity: Number(l.quantity),
          issueDate: issueDate ? toApiDateFormat(issueDate) : undefined,
        });
        issued += 1;
        setIssueLines((prev) => prev.filter((x) => x.key !== l.key));
      }
      toast.success(issued === 1 ? 'Material issued.' : `${issued} materials issued.`);
      setIsMaterialModalOpen(false);
      fetchData();
    } catch (err) {
      console.error('Error issuing material:', err);
      const errMsg = getErrorMessage(err, 'Failed to issue material to project.');
      setMaterialModalError(issued > 0 ? `${issued} issued, then this failed: ${errMsg}` : errMsg);
      toast.error(errMsg);
      if (issued > 0) fetchData();
    } finally {
      setSubmittingMaterial(false);
    }
  };

  // Delete one expense, then refresh the cost figures without reloading the whole page
  const handleConfirmDeleteExpense = async () => {
    if (!expenseToDelete) return;
    setIsDeletingExpense(true);
    try {
      await axiosInstance.delete(`/project-expenses/${expenseToDelete.id}`);
      setExpenses((prev) => prev.filter((x) => x.id !== expenseToDelete.id));
      toast.success('Expense deleted.');
      setExpenseToDelete(null);
      axiosInstance
        .get(`/projects/${id}/profitability`)
        .then((res) => setProfitability(res.data.data))
        .catch(() => {});
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete expense.'));
    } finally {
      setIsDeletingExpense(false);
    }
  };

  // Expense Handlers
  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    setExpenseModalError(null);

    if (!expenseForm.category) {
      setExpenseModalError('Please select an expense category.');
      return;
    }
    if (!expenseForm.description.trim()) {
      setExpenseModalError('Please provide an expense description.');
      return;
    }
    const amt = Number(expenseForm.amount);
    if (isNaN(amt) || amt <= 0) {
      setExpenseModalError('Amount must be greater than 0.');
      return;
    }

    setSubmittingExpense(true);

    const payload = {
      project: id,
      category: expenseForm.category,
      description: expenseForm.description.trim(),
      amount: amt,
      expenseDate: expenseForm.expenseDate ? toApiDateFormat(expenseForm.expenseDate) : undefined,
      vendorName: expenseForm.vendorName ? expenseForm.vendorName.trim() : undefined,
      billNumber: expenseForm.billNumber ? expenseForm.billNumber.trim() : undefined,
      notes: expenseForm.notes ? expenseForm.notes.trim() : undefined,
    };

    try {
      await axiosInstance.post('/project-expenses', payload);
      toast.success('Project expense logged successfully!');
      setIsExpenseModalOpen(false);

      setExpenseForm({
        category: 'TRANSPORT',
        description: '',
        amount: '',
        expenseDate: toApiDateFormat(new Date()),
        vendorName: '',
        billNumber: '',
        notes: '',
      });

      fetchData();
    } catch (err) {
      console.error('Error recording project expense:', err);
      const errMsg = getErrorMessage(err, 'Failed to record project expense.');
      setExpenseModalError(errMsg);
      toast.error(errMsg);
    } finally {
      setSubmittingExpense(false);
    }
  };

  // Labour Handlers (Phase 10)
  const handleOpenAddLabour = () => {
    setAssignKind('LABOUR');
    setIsAssignLabourModalOpen(true);
  };

  const handleOpenAssignContractor = () => {
    setAssignKind('CONTRACTOR');
    setIsAssignLabourModalOpen(true);
  };

  // Contractor: stop on this project only (his other projects carry on)
  const handleConfirmStopContractor = async () => {
    if (!contractorToStop) return;
    setIsStoppingContractor(true);
    try {
      await stopLabour(contractorToStop.id, undefined, project?.id || project?._id || id);
      toast.success(`Contractor "${contractorToStop.name}" stopped on this project.`);
      setContractorToStop(null);
      fetchData();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to stop contractor.'));
    } finally {
      setIsStoppingContractor(false);
    }
  };

  const handleOpenEditContract = (labourItem) => {
    setContractToEdit(labourItem);
    setContractForm({
      areaSqFt: labourItem.areaSqFt != null ? String(labourItem.areaSqFt) : '',
      ratePerSqFt: labourItem.ratePerSqFt != null ? String(labourItem.ratePerSqFt) : '',
    });
    setContractFormError('');
  };

  const handleSaveContract = async (e) => {
    e.preventDefault();
    if (!contractToEdit?.assignmentId) return;
    const area = Number(contractForm.areaSqFt);
    const rate = Number(contractForm.ratePerSqFt);
    if (!(area > 0 && rate > 0)) {
      setContractFormError('Enter the area and rate (both more than 0)');
      return;
    }
    setIsSavingContract(true);
    try {
      await updateContractAssignment(contractToEdit.id, contractToEdit.assignmentId, { areaSqFt: area, ratePerSqFt: rate });
      toast.success(`Contract for "${contractToEdit.name}" updated.`);
      setContractToEdit(null);
      fetchData();
    } catch (err) {
      setContractFormError(getErrorMessage(err, 'Failed to update contract.'));
    } finally {
      setIsSavingContract(false);
    }
  };

  const handleOpenEditLabour = (labourItem) => {
    setLabourModalMode('edit');
    setActiveLabour(labourItem);
    setIsLabourModalOpen(true);
  };

  const handleOpenStopLabour = (labourItem) => {
    setLabourToStop(labourItem);
    setIsStopModalOpen(true);
  };

  const handleConfirmStopLabour = async (stopDate) => {
    if (!labourToStop) return;
    setIsStopping(true);
    try {
      await stopLabour(labourToStop.id, stopDate);
      toast.success(`Labour worker "${labourToStop.name}" has been stopped.`);
      setIsStopModalOpen(false);
      setLabourToStop(null);
      fetchData();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to stop labour worker.'));
    } finally {
      setIsStopping(false);
    }
  };

  const handleLabourModalSuccess = (savedLabour) => {
    setIsLabourModalOpen(false);
    setActiveLabour(null);
    toast.success(
      labourModalMode === 'edit'
        ? `Labour worker "${savedLabour?.name || 'worker'}" updated successfully.`
        : `Labour worker "${savedLabour?.name || 'worker'}" assigned to project successfully.`
    );
    fetchData();
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 space-y-3">
        <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-emerald-600"></div>
        <p className="text-sm text-gray-400 font-medium">Loading project information...</p>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 text-center space-y-4">
        <div className="p-8 bg-white border border-gray-200 rounded-2xl shadow-sm space-y-4">
          <FaExclamationTriangle className="text-rose-500 text-4xl mx-auto" />
          <h3 className="text-lg font-extrabold text-slate-900">Project Not Found</h3>
          <p className="text-xs text-gray-500 max-w-md mx-auto">{error || 'The requested project could not be found.'}</p>
          <button
            type="button"
            onClick={() => navigate('/projects')}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition-all inline-flex items-center space-x-2"
          >
            <FaArrowLeft className="text-xs" />
            <span>Back to Projects Directory</span>
          </button>
        </div>
      </div>
    );
  }

  const badge = STATUS_BADGES[project.status] || { label: project.status, cls: BADGE.grey };
  const endKey = project.expectedEndDate ? toApiDateFormat(project.expectedEndDate) : '';
  const isOverdue = project.status === 'IN_PROGRESS' && endKey && endKey < toApiDateFormat(new Date());

  // Calculate Material Consumption Totals (Fixed 18% Project GST)
  // Returned leftover comes off at the value it was issued at
  const returnedCost = roundToTwo(materialReturns.reduce((s, r) => s + Number(r.actualCostTotal || 0), 0));
  const returnedGst = roundToTwo(materialReturns.reduce((s, r) => s + Number(r.inputGst || 0), 0));
  const returnedValue = roundToTwo(materialReturns.reduce((s, r) => s + Number(r.valueIncludingGST || 0), 0));
  const returnedItemCount = new Set(materialReturns.map((r) => r.productId)).size;

  const grossActualCost = materials.reduce((sum, m) => sum + (m.actualCostTotal || 0), 0);
  const totalActualCost = roundToTwo(grossActualCost - returnedCost);
  const grossInputGst = materials.reduce(
    (sum, m) =>
      sum +
      (m.inputGst != null
        ? Number(m.inputGst)
        : roundToTwo(Number(m.actualCostTotal || 0) * PROJECT_GST_MULTIPLIER)),
    0
  );
  const totalInputGst = roundToTwo(grossInputGst - returnedGst);
  const grossIssuedValue = materials.reduce(
    (sum, m) =>
      sum +
      (m.issuedMaterialValueIncludingGST != null
        ? Number(m.issuedMaterialValueIncludingGST)
        : roundToTwo(
            Number(m.actualCostTotal || 0) +
              (m.inputGst != null
                ? Number(m.inputGst)
                : roundToTwo(Number(m.actualCostTotal || 0) * PROJECT_GST_MULTIPLIER))
          )),
    0
  );
  const totalIssuedValue = roundToTwo(grossIssuedValue - returnedValue);

  // Calculate Project Expense Totals
  const totalExpenses = expenses.reduce((sum, e) => sum + (e.amount || 0), 0);

  // Group Category Totals
  const categoryTotals = expenses.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + (e.amount || 0);
    return acc;
  }, {});

  // Calculate Project Labour Totals (Phase 10 — Derived directly from Labour records)
  const activeLabourCount = labours.filter((l) => l.status === 'ACTIVE').length;
  const totalLabourEarned = sumLabourEarned(labours);
  const totalLabourPaid = labours.reduce((sum, l) => sum + (Number(l.totalPaid) || 0), 0);
  const totalLabourBalance = totalLabourEarned - totalLabourPaid;


  const isClosedProject = project.status === 'COMPLETED' || project.status === 'CANCELLED';

  // Labour cost = wages earned so far (same numbers as the Labour tab)
  const {
    budget: budgetAmount,
    materialCost,
    expenseCost,
    totalSpent,
    remaining,
    marginLeft,
  } = projectBudgetFigures(project, profitability, labours);

  const budgetCards = profitability
    ? [
        { label: 'Budget', value: budgetAmount },
        { label: 'Materials', value: materialCost },
        { label: 'Expenses', value: expenseCost },
        { label: 'Labour', value: totalLabourEarned },
        { label: 'Total spent', value: totalSpent },
        { label: 'Remaining', value: remaining, valueClass: remaining >= 0 ? 'text-[#4ADE80]' : 'text-rose-500' },
      ]
    : [];

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'materials', label: 'Materials', count: materials.length },
    { key: 'expenses', label: 'Expenses', count: expenses.length },
    { key: 'labour', label: 'Labour', count: labours.length },
  ];

  const creatorName = project.creator?.name || '-';

  return (
    <div className="space-y-5 animate-fadeIn pb-16">
      {/* Header: name + status, code underneath, Edit on the right */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/projects')}
            title="Back to projects"
            aria-label="Back to projects"
            className="mt-0.5 w-9 h-9 shrink-0 rounded-lg border border-gray-200 text-gray-400 hover:text-slate-900 hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer focus:outline-none"
          >
            <FaArrowLeft className="text-xs" />
          </button>
          <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-semibold text-slate-900">{project.name}</h1>
            <span className={`px-2.5 py-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 ${badge.cls}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
              {badge.label}
            </span>
            {isOverdue && (
              <span className={`px-2.5 py-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 ${BADGE.red}`}>
                <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
                Overdue
              </span>
            )}
          </div>
          <p className="text-sm text-gray-400 mt-0.5">{project.projectCode}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsEditModalOpen(true)}
          className="px-4 py-2 bg-white hover:bg-gray-100 border border-gray-200 text-slate-700 text-sm rounded-xl transition-all flex items-center gap-2 cursor-pointer shrink-0"
        >
          <FaEdit className="text-xs" />
          Edit
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-gray-200 overflow-x-auto hide-scrollbar">
        {tabs.map((t) => {
          const isActive = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2 -mb-px border-b-2 text-sm whitespace-nowrap transition-colors cursor-pointer flex items-center gap-2 focus:outline-none focus-visible:outline-none ${
                isActive ? 'border-[#FFB82E] text-[#FFC14D]' : 'border-transparent text-gray-400 hover:text-slate-900'
              }`}
            >
              {t.label}
              {t.count !== undefined && (
                <span
                  className={`px-1.5 min-w-[20px] text-center rounded-md text-[11px] ${
                    isActive ? 'bg-[#FFB82E]/15 text-[#FFC14D]' : 'bg-gray-100 text-gray-400'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <>
          {/* Project details: one row of icon + label + value, notes underneath */}
          {(() => {
            let timelineNote = null;
            if (project.expectedEndDate && !isClosedProject) {
              const end = new Date(project.expectedEndDate);
              end.setHours(0, 0, 0, 0);
              const today = new Date();
              today.setHours(0, 0, 0, 0);
              const days = Math.round((end - today) / 86400000);
              if (days > 0) timelineNote = { text: `${days} ${days === 1 ? 'day' : 'days'} left`, cls: 'text-gray-400' };
              else if (days === 0) timelineNote = { text: 'Ends today', cls: 'text-[#FFC14D]' };
              else timelineNote = { text: `Overdue by ${-days} ${days === -1 ? 'day' : 'days'}`, cls: 'text-rose-500' };
            }
            const items = [
              { icon: LuMapPin, label: 'Site', value: capitalise(project.siteAddress) || '-' },
              {
                icon: LuCalendarDays,
                label: 'Timeline',
                value: formatDateRange(project.startDate, project.expectedEndDate, 'Ongoing'),
                note: timelineNote,
              },
              {
                icon: LuWallet,
                label: 'Budget',
                value: project.budget !== undefined && project.budget !== null ? formatRupees(project.budget) : 'Not set',
              },
              { icon: LuUser, label: 'Created by', value: creatorName },
            ];
            return (
              <div className="bg-white border border-gray-200 rounded-2xl">
                <div className="grid grid-cols-2 lg:grid-cols-[1fr_1.35fr_1fr_1fr]">
                  {items.map((it, i) => {
                    const Icon = it.icon;
                    return (
                      <div
                        key={it.label}
                        className={`flex items-center gap-4 px-5 py-4 min-w-0 ${i > 0 ? 'lg:border-l border-gray-200' : ''} ${i % 2 === 1 ? 'border-l lg:border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''}`}
                      >
                        <span className="w-12 h-12 shrink-0 rounded-xl bg-[#FFB82E]/10 text-[#FFC14D] flex items-center justify-center">
                          <Icon className="text-[22px]" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-gray-400 whitespace-nowrap">
                            {it.label}
                            {it.note && <span className={`ml-2 text-xs ${it.note.cls}`}>· {it.note.text}</span>}
                          </p>
                          <p className="text-base 2xl:text-lg font-medium text-slate-900 mt-0.5 leading-snug truncate" title={it.value}>{it.value}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {project.notes && (
                  <div className="flex items-start gap-3 px-4 py-3 border-t border-gray-200 text-sm">
                    <LuStickyNote className="text-gray-400 mt-0.5 shrink-0" />
                    <p className="text-slate-700 break-words">{project.notes}</p>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Budget and costs */}
          {profitability && (
            <div className="bg-white p-5 border border-gray-200 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Budget and costs <span className="text-gray-400 font-normal">(excl. GST)</span>
                </h3>
                <span className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${remaining >= 0 ? BADGE.green : BADGE.red}`}>
                  Margin left {marginLeft}%
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {budgetCards.map((c) => (
                  <div key={c.label} className="px-4 py-3 rounded-xl border border-gray-200 bg-gray-50">
                    <p className="text-xs text-gray-400">{c.label}</p>
                    <p className={`text-lg font-semibold font-mono mt-0.5 ${c.valueClass || 'text-slate-900'}`}>{formatRupees(c.value)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* GST Summary (Fixed 18% Rule) */}
          {profitability && (
            <div className="bg-white p-5 border border-gray-200 rounded-2xl space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">GST summary</h3>
                <p className="text-xs text-gray-400 mt-0.5">Input tax credit on issued materials, at the fixed 18% rate.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="px-4 py-3 rounded-xl border border-gray-200 bg-gray-50">
                  <p className="text-xs text-gray-400">Input GST @ 18%</p>
                  <p className="text-lg font-semibold font-mono mt-0.5 text-slate-900">{formatRupees(profitability.inputGstIssuedMaterials || 0)}</p>
                </div>
                <div className="px-4 py-3 rounded-xl border border-gray-200 bg-gray-50">
                  <p className="text-xs text-gray-400">Issued material value (incl. GST)</p>
                  <p className="text-lg font-semibold font-mono mt-0.5 text-slate-900">
                    {formatRupees(profitability.issuedMaterialValueIncludingGST || 0)}
                  </p>
                </div>
                <div className="px-4 py-3 rounded-xl border border-gray-200 bg-gray-50">
                  <p className="text-xs text-gray-400">Input GST to claim</p>
                  <p className="text-lg font-semibold font-mono mt-0.5 text-[#FFC14D]">
                    {formatRupees(
                      profitability.totalInputGstClaimable !== undefined
                        ? profitability.totalInputGstClaimable
                        : profitability.inputGstIssuedMaterials || 0
                    )}
                  </p>
                </div>
              </div>

              <p className="text-xs text-gray-400">
                Only the material cost excluding GST is taken from the project budget. GST is tracked separately here.
              </p>
            </div>
          )}
        </>
      )}

      {/* MATERIALS */}
      {activeTab === 'materials' && (() => {
        const lines = materials
          .map(materialLine)
          .sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || '') || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

        // By material: numbered in the order first issued, so new materials are added at the bottom
        const byMaterial = [];
        const matIndex = {};
        const productKey = (l) =>
          l.productId || l.product?.id || l.product?._id || (typeof l.product === 'string' ? l.product : '') || l.productName;
        [...lines].reverse().forEach((l) => {
          const key = productKey(l);
          if (!matIndex[key]) {
            matIndex[key] = {
              key,
              productId: l.productId || l.product?.id || l.product?._id,
              name: l.productName,
              sku: l.sku,
              unit: l.unit,
              qty: 0,
              returned: 0,
              returnable: 0,
              billed: 0,
              cost: 0,
              gst: 0,
              value: 0,
              lastDate: l.issueDate,
              issues: [],
            };
            byMaterial.push(matIndex[key]);
          }
          const g = matIndex[key];
          g.qty += Number(l.quantity) || 0;
          g.returnable += returnableQty(l);
          g.billed += Number(l.billedQuantity || 0);
          g.cost += l.cost;
          g.gst += l.gst;
          g.value += l.value;
          g.lastDate = l.issueDate;
          g.issues.push(l);
        });

        // Returned leftover: quantity and money come off the material's row (net)
        const returnLines = materialReturns.map(returnLine);
        returnLines.forEach((r) => {
          const g = matIndex[productKey(r)];
          if (!g) return;
          g.returned += Number(r.quantity) || 0;
          g.cost -= r.cost;
          g.gst -= r.gst;
          g.value -= r.value;
        });

        // By date: one row per day, issued and returned items together (net totals)
        const byDate = [];
        const dateIndex = {};
        const dayOf = (key, date) => {
          if (!dateIndex[key]) {
            dateIndex[key] = { key, date, qty: 0, cost: 0, gst: 0, value: 0, items: [], returns: [] };
            byDate.push(dateIndex[key]);
          }
          return dateIndex[key];
        };
        lines.forEach((l) => {
          const d = dayOf(l.dateKey, l.issueDate);
          d.qty += Number(l.quantity) || 0;
          d.cost += l.cost;
          d.gst += l.gst;
          d.value += l.value;
          d.items.push(l);
        });
        returnLines.forEach((r) => {
          const d = dayOf(r.dateKey, r.returnDate);
          d.qty -= Number(r.quantity) || 0;
          d.cost -= r.cost;
          d.gst -= r.gst;
          d.value -= r.value;
          d.returns.push(r);
        });
        byDate.sort((a, b) => (b.key || '').localeCompare(a.key || ''));

        const toggleDate = (key) =>
          setExpandedDates((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
          });

        const qtyCell = (qty, unit) => (
          <>
            {Number(roundToTwo(qty))} <span className="text-gray-400">{unit}</span>
          </>
        );

        return (
          <div className="space-y-4">
            <SectionHead
              title="Materials issued"
              subtitle="Stock sent from the store to this site."
              actionLabel="Issue material"
              onAction={openIssueModal}
              disabled={isClosedProject}
              disabledTitle={`Cannot issue materials to a ${badge.label.toLowerCase()} project`}
            />

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <MiniCard label="Cost (excl. GST)" value={formatRupees(totalActualCost)} />
              <MiniCard label="Input GST @ 18%" value={formatRupees(totalInputGst)} />
              <MiniCard label="Value (incl. GST)" value={formatRupees(totalIssuedValue)} />
              <MiniCard label="Materials" value={byMaterial.length} note={`(${materials.length} issues)`} />
              <MiniCard
                label="Transferred"
                value={formatRupees(returnedCost)}
                note={`(${returnedItemCount} ${returnedItemCount === 1 ? 'item' : 'items'})`}
                valueClass={returnedCost > 0 ? 'text-[#FFC14D]' : 'text-slate-900'}
              />
            </div>

            {materials.length === 0 ? (
              <EmptyLine>No materials issued yet.</EmptyLine>
            ) : (
              <>
                {/* View switch */}
                <div className="inline-flex p-1 rounded-xl border border-gray-200 bg-white">
                  {[
                    { key: 'material', label: 'By material' },
                    { key: 'date', label: 'By date' },
                  ].map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => setMaterialView(v.key)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        materialView === v.key ? 'bg-[#FFB82E]/15 text-[#FFC14D]' : 'text-gray-400 hover:text-slate-900'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>

                {materialView === 'material' ? (
                  <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs text-gray-600">
                      <thead className="bg-gray-50 text-gray-500 text-[10px]">
                        <tr>
                          <th className="p-3 pr-0 w-10">#</th>
                          <th className="p-3">Material</th>
                          <th className="p-3 text-right">Total qty</th>
                          <th className="p-3 text-right">Cost excl. GST</th>
                          <th className="p-3 text-right">GST 18%</th>
                          <th className="p-3 text-right">Value incl. GST</th>
                          {canReturnMaterial && <th className="p-3 w-20"></th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {byMaterial.map((g, idx) => (
                          <tr key={g.key} className="hover:bg-[#FFB82E]/[0.05] transition-colors">
                            <td className="p-3 pr-0 text-gray-400 font-mono">{idx + 1}</td>
                            <td className="p-3">
                              <div className="text-slate-900">{g.name}</div>
                              {g.sku && <div className="text-[11px] text-gray-400">{g.sku}</div>}
                            </td>
                            <td className="p-3 text-right whitespace-nowrap text-slate-900">
                              {qtyCell(g.qty - g.returned, g.unit)}
                              {g.returned > 0 && (
                                <span className="ml-1 text-[11px] text-[#FFC14D]">(−{Number(roundToTwo(g.returned))} transferred)</span>
                              )}
                            </td>
                            <td className="p-3 text-right font-mono text-slate-900">{formatPaise(g.cost)}</td>
                            <td className="p-3 text-right font-mono">{formatPaise(g.gst)}</td>
                            <td className="p-3 text-right font-mono text-slate-900">{formatPaise(g.value)}</td>
                            {canReturnMaterial && (
                              <td className="p-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => openReturnModal(g)}
                                  disabled={g.returnable <= 0 || !g.productId}
                                  title={
                                    g.returnable > 0
                                      ? 'Transfer leftover back to inventory or to another project'
                                      : 'Nothing left to transfer (all transferred or invoiced)'
                                  }
                                  className="px-2.5 py-1 rounded-md text-[11px] border border-[#FFB82E]/30 text-[#FFC14D] bg-[#FFB82E]/10 hover:bg-[#FFB82E]/20 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  Transfer
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs text-gray-600">
                      <thead className="bg-gray-50 text-gray-500 text-[10px]">
                        <tr>
                          <th className="p-3">Date</th>
                          <th className="p-3 text-right">Items</th>
                          <th className="p-3 text-right">Total qty</th>
                          <th className="p-3 text-right">Cost excl. GST</th>
                          <th className="p-3 text-right">GST 18%</th>
                          <th className="p-3 text-right">Value incl. GST</th>
                          <th className="p-3 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {byDate.map((d) => {
                          const open = expandedDates.has(d.key);
                          // Same material issued twice on one day shows as one line
                          const products = [];
                          const pIndex = {};
                          d.items.forEach((l) => {
                            const k = l.productName;
                            if (!pIndex[k]) {
                              pIndex[k] = { key: k, name: l.productName, unit: l.unit, qty: 0 };
                              products.push(pIndex[k]);
                            }
                            pIndex[k].qty += Number(l.quantity) || 0;
                          });
                          // Returned the same day to the same place shows as one line
                          const returned = [];
                          const rIndex = {};
                          d.returns.forEach((r) => {
                            const dest = returnDestinationLabel(r);
                            const k = `${r.productName}|${dest}`;
                            if (!rIndex[k]) {
                              rIndex[k] = { key: k, name: r.productName, unit: r.unit, qty: 0, dest };
                              returned.push(rIndex[k]);
                            }
                            rIndex[k].qty += Number(r.quantity) || 0;
                          });
                          const returnedCount = new Set(d.returns.map((r) => r.productName)).size;
                          return (
                            <React.Fragment key={d.key}>
                              <tr
                                onClick={() => toggleDate(d.key)}
                                className={`cursor-pointer transition-colors ${open ? 'bg-[#FFB82E]/[0.05]' : 'hover:bg-[#FFB82E]/[0.05]'}`}
                              >
                                <td className="p-3 text-slate-900 whitespace-nowrap">
                                  {formatDateShortMonth(d.date, '-')}
                                  {returnedCount > 0 && (
                                    <span className={`ml-2 px-1.5 py-0.5 rounded-md border text-[10px] font-medium ${BADGE.amber}`}>
                                      {returnedCount} transferred
                                    </span>
                                  )}
                                </td>
                                <td className="p-3 text-right text-slate-900">{products.length}</td>
                                <td className="p-3 text-right text-slate-900">
                                  {d.qty < 0 ? `−${Number(roundToTwo(-d.qty))}` : Number(roundToTwo(d.qty))}
                                </td>
                                <td className="p-3 text-right font-mono text-slate-900">{formatPaise(d.cost)}</td>
                                <td className="p-3 text-right font-mono">{formatPaise(d.gst)}</td>
                                <td className="p-3 text-right font-mono text-slate-900">{formatPaise(d.value)}</td>
                                <td className="p-3 text-gray-400">
                                  <LuChevronDown className={`transition-transform ${open ? 'rotate-180 text-[#FFC14D]' : ''}`} />
                                </td>
                              </tr>
                              {open && (
                                <tr>
                                  <td colSpan={7} className="p-0 bg-gray-50/60">
                                    {/* Long days scroll inside, about 5 products visible */}
                                    <div className="max-h-[11rem] overflow-y-auto">
                                      <table className="w-full text-[11px]">
                                        <tbody className="divide-y divide-gray-100">
                                          {products.map((p, i) => (
                                            <tr key={p.key}>
                                              <td className="py-2 pl-8 pr-2 w-10 text-gray-400">{i + 1}</td>
                                              <td className="py-2 px-3 text-slate-700">{p.name}</td>
                                              <td className="py-2 px-3 text-right whitespace-nowrap w-40">{qtyCell(p.qty, p.unit)}</td>
                                              <td className="w-[45%]"></td>
                                            </tr>
                                          ))}
                                          {returned.map((p, i) => (
                                            <tr key={`ret-${p.key}`}>
                                              <td className="py-2 pl-8 pr-2 w-10 text-gray-400">{products.length + i + 1}</td>
                                              <td className="py-2 px-3 text-slate-700">
                                                {p.name}
                                                <span className={`ml-2 px-1.5 py-0.5 rounded-md border text-[10px] ${BADGE.amber}`}>
                                                  {p.dest}
                                                </span>
                                              </td>
                                              <td className="py-2 px-3 text-right whitespace-nowrap w-40 text-[#FFC14D]">
                                                −{Number(roundToTwo(p.qty))} <span className="text-gray-400">{p.unit}</span>
                                              </td>
                                              <td className="w-[45%]"></td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* EXPENSES */}
      {activeTab === 'expenses' && (
        <div className="space-y-4">
          <SectionHead
            title="Expenses"
            subtitle="Transport, rental and other site costs."
            actionLabel="Add expense"
            onAction={() => setIsExpenseModalOpen(true)}
            disabled={isClosedProject}
            disabledTitle={`Cannot add expenses to a ${badge.label.toLowerCase()} project`}
          />

          <div className="grid grid-cols-2 gap-3">
            <MiniCard label="Total expenses" value={formatRupees(totalExpenses)} />
            <MiniCard label="Entries" value={expenses.length} />
          </div>

          {expenses.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.entries(categoryTotals).map(([cat, amt]) => (
                <span key={cat} className="px-2.5 py-1 rounded-md border border-gray-200 bg-gray-50 text-xs text-gray-500">
                  {categoryLabel(cat)} <span className="font-mono text-slate-900 ml-1">{formatRupees(amt)}</span>
                </span>
              ))}
            </div>
          )}

          {expenses.length === 0 ? (
            <EmptyLine>No expenses recorded yet.</EmptyLine>
          ) : (
            <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs text-gray-600">
                <thead className="bg-gray-50 text-gray-500 text-[10px]">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Description</th>
                    <th className="p-3">Vendor</th>
                    <th className="p-3">Bill no.</th>
                    <th className="p-3 text-right">Amount</th>
                    <th className="p-3">Added by</th>
                    {canDeleteExpense && <th className="p-3" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {expenses.map((e) => (
                    <tr key={e.id} className="hover:bg-[#FFB82E]/[0.05] transition-colors">
                      <td className="p-3 whitespace-nowrap">{formatDateShortMonth(e.expenseDate, '-')}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] whitespace-nowrap ${BADGE.grey}`}>{categoryLabel(e.category)}</span>
                      </td>
                      <td className="p-3 text-slate-900">{e.description}</td>
                      <td className="p-3">{e.vendorName || '-'}</td>
                      <td className="p-3 text-gray-400">{e.billNumber || '-'}</td>
                      <td className="p-3 text-right font-mono text-slate-900">{formatPaise(e.amount)}</td>
                      <td className="p-3 text-gray-400">{e.createdBy?.name || 'Accounts staff'}</td>
                      {canDeleteExpense && (
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            disabled={e.isBilled}
                            onClick={() => setExpenseToDelete(e)}
                            className="px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap border-rose-500/30 text-rose-500 hover:bg-rose-500/10 cursor-pointer disabled:border-gray-200 disabled:text-gray-500 disabled:bg-transparent disabled:cursor-not-allowed"
                            title={e.isBilled ? 'Already on a customer invoice' : 'Delete this expense'}
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* LABOUR */}
      {activeTab === 'labour' && (
        <div className="space-y-4">
          <SectionHead
            title="Labour"
            subtitle="Workers on this site, what they earned and what is still owed."
            actionLabel={canManageLabour ? 'Assign labour' : null}
            onAction={handleOpenAddLabour}
            secondaryActionLabel={canManageLabour ? 'Assign contractor' : null}
            onSecondaryAction={handleOpenAssignContractor}
            disabled={isClosedProject}
            disabledTitle={`Cannot assign labour to a ${badge.label.toLowerCase()} project`}
          />

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MiniCard label="Workers" value={labours.length} note={`(${activeLabourCount} active)`} />
            <MiniCard label="Earned" value={formatRupees(totalLabourEarned)} />
            <MiniCard label="Paid" value={formatRupees(totalLabourPaid)} valueClass="text-[#4ADE80]" />
            <MiniCard
              label={totalLabourBalance < 0 ? 'Overpaid' : 'To pay'}
              value={formatRupees(Math.abs(totalLabourBalance))}
              valueClass={totalLabourBalance < 0 ? 'text-rose-500' : totalLabourBalance === 0 ? 'text-slate-900' : 'text-[#FFC14D]'}
            />
          </div>

          {labours.length === 0 ? (
            <EmptyLine>No workers assigned yet.</EmptyLine>
          ) : (
            <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs text-gray-600">
                <thead className="bg-gray-50 text-gray-500 text-[10px]">
                  <tr>
                    <th className="p-3">Worker</th>
                    <th className="p-3 text-right">Wage / rate</th>
                    <th className="p-3">Worked</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Earned</th>
                    <th className="p-3 text-right">Paid</th>
                    <th className="p-3 text-right">Balance</th>
                    <th className="p-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {labours.map((l) => {
                    const isActive = l.status === 'ACTIVE';
                    const isContractor = l.type === 'CONTRACTOR';
                    const balance = Number(l.balance || 0);
                    return (
                      <tr key={l.id} className="hover:bg-[#FFB82E]/[0.05] transition-colors">
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/labour/${l.id}`, {
                                state: { backTo: `/projects/${id}`, backLabel: 'Back to project', backState: { tab: 'labour' } },
                              })
                            }
                            className="text-sm text-slate-900 hover:text-[#FFC14D] text-left cursor-pointer transition-colors"
                            title="Open profile"
                          >
                            {l.name}
                          </button>
                          {isContractor && (
                            <span className={`ml-1.5 align-middle px-1.5 py-0.5 rounded-md border text-[10px] leading-none ${BADGE.purple}`}>
                              Contractor
                            </span>
                          )}
                          {l.mobile && <div className="text-[11px] text-gray-400">{l.mobile}</div>}
                        </td>
                        <td className="p-3 text-right font-mono">
                          {isContractor ? (
                            <>
                              <div className="whitespace-nowrap">₹{Number(l.ratePerSqFt || 0).toLocaleString('en-IN')}/sq ft</div>
                              <div className="text-[10px] text-gray-400 whitespace-nowrap">
                                {Number(l.areaSqFt || 0).toLocaleString('en-IN')} sq ft
                              </div>
                            </>
                          ) : (
                            formatRupees(l.dailyWage)
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {formatDateRange(l.assignmentStartDate || l.startDate, l.stoppedAt, 'today')}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap ${
                              isActive ? BADGE.green : BADGE.grey
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono text-slate-900">{formatPaise(l.totalEarned)}</td>
                        <td className="p-3 text-right font-mono">{formatPaise(l.totalPaid)}</td>
                        <td className={`p-3 text-right font-mono ${balance < 0 ? 'text-rose-500' : balance === 0 ? 'text-gray-400' : 'text-slate-900'}`}>
                          {balance < 0 ? '-' : ''}
                          {formatPaise(Math.abs(balance))}
                          {balance < 0 && <div className="text-[10px] text-rose-500">Overpaid</div>}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentLabour(l);
                                setIsPaymentModalOpen(true);
                              }}
                              className="px-4 py-1.5 rounded-lg text-xs bg-[#FFB82E]/10 text-[#FFC14D] border border-[#FFB82E]/30 hover:bg-[#FFB82E]/20 transition-colors cursor-pointer whitespace-nowrap"
                              title="Record payment"
                            >
                              Pay
                            </button>
                            {canManageLabour && isContractor && (
                              <button
                                type="button"
                                disabled={!l.assignmentId}
                                onClick={() => handleOpenEditContract(l)}
                                className="px-3 py-1.5 rounded-lg text-xs border border-gray-200 text-slate-700 hover:bg-gray-100 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                title="Change area / rate"
                              >
                                Edit
                              </button>
                            )}
                            {canManageLabour && (
                              <button
                                type="button"
                                disabled={!isActive || isClosedProject}
                                onClick={() => (isContractor ? setContractorToStop(l) : handleOpenStopLabour(l))}
                                className="px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap border-rose-500/30 text-rose-500 hover:bg-rose-500/10 cursor-pointer disabled:border-gray-200 disabled:text-gray-500 disabled:bg-transparent disabled:cursor-not-allowed"
                                title={!isActive ? 'Already stopped' : isClosedProject ? 'Project is closed' : 'Stop this worker'}
                              >
                                Stop
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* RETURN MATERIAL MODAL */}
      {returnTarget && (() => {
        const g = returnTarget;
        const qty = Number(returnForm.quantity) || 0;
        const overMax = qty > g.returnable;
        const est = qty > 0 && !overMax ? planReturnValue(g.issues, qty) : { cost: 0, gst: 0, value: 0 };
        // Any date from the project start onwards (after completion is fine)
        const projectStartKey = project.startDate ? toApiDateFormat(project.startDate) : '';
        const destOptions = (otherProjects || [])
          .filter((p) => (p.id || p._id) !== id && p.status !== 'COMPLETED' && p.status !== 'CANCELLED')
          .map((p) => ({ value: p.id || p._id, label: p.name, hint: p.projectCode, searchText: p.projectCode }));
        const destProject = destOptions.find((o) => o.value === returnForm.destinationProject);
        const destText =
          returnForm.destination === 'PROJECT'
            ? `to ${destProject ? `${destProject.hint} ${destProject.label}` : 'the other project'}`
            : 'back to inventory';
        const inputCls =
          'w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-xs sm:text-sm bg-transparent text-slate-900 placeholder-gray-500 focus:outline-none focus:border-[#FFB82E]/60 transition-colors';
        const labelCls = 'block text-xs text-gray-400 mb-1.5';

        return (
          <>
            <div className="fixed inset-0 z-50 overflow-y-auto hide-scrollbar bg-black/60 backdrop-blur-sm animate-fadeIn">
              <div className="min-h-full flex items-center justify-center p-4">
                <div className="bg-white border border-gray-200 rounded-2xl max-w-lg w-full shadow-2xl relative">
                  <div className="flex items-start justify-between px-6 pt-5 pb-1">
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-slate-900">Transfer material</h3>
                      <p className="text-xs text-gray-400 mt-0.5 truncate">
                        leftover <span className="text-slate-700">{g.name}</span> from{' '}
                        <span className="text-slate-700">{project.name}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeReturnModal}
                      disabled={submittingReturn}
                      className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-400 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Close"
                    >
                      <FaTimes className="text-xs" />
                    </button>
                  </div>

                  <form onSubmit={handleReturnReview} className="px-6 pt-4 pb-5 space-y-4">
                    {returnError && (
                      <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs flex items-center gap-2">
                        <FaExclamationTriangle className="flex-shrink-0" />
                        <span>{returnError}</span>
                      </div>
                    )}

                    <div>
                      <label className={labelCls}>Transfer to</label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { key: 'INVENTORY', label: 'Back to inventory', note: 'Adds to inventory stock' },
                          { key: 'PROJECT', label: 'Another project', note: 'Issued there at the same price' },
                        ].map((o) => (
                          <button
                            key={o.key}
                            type="button"
                            onClick={() => updateReturnForm({ destination: o.key })}
                            className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                              returnForm.destination === o.key
                                ? 'border-[#FFB82E]/60 bg-[#FFB82E]/10'
                                : 'border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <span className={`block text-sm ${returnForm.destination === o.key ? 'text-[#FFC14D]' : 'text-slate-900'}`}>
                              {o.label}
                            </span>
                            <span className="block text-[11px] text-gray-400 mt-0.5">{o.note}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {returnForm.destination === 'PROJECT' && (
                      <div>
                        <label className={labelCls}>Project</label>
                        {otherProjects === null ? (
                          <p className="text-xs text-gray-400 py-2">Loading projects...</p>
                        ) : destOptions.length === 0 ? (
                          <p className="text-xs text-gray-400 py-2">No other active project to send it to.</p>
                        ) : (
                          <FilterSelect
                            size="md"
                            searchable
                            value={returnForm.destinationProject}
                            placeholder="Choose a project"
                            options={destOptions}
                            onChange={(v) => updateReturnForm({ destinationProject: v })}
                          />
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className={labelCls}>Quantity</label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0.001"
                            step="any"
                            autoFocus
                            value={returnForm.quantity}
                            onChange={(e) => updateReturnForm({ quantity: e.target.value })}
                            placeholder="0"
                            className={`${inputCls} pr-11 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
                              overMax ? 'border-rose-500/60' : ''
                            }`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{g.unit || 'pcs'}</span>
                        </div>
                      </div>
                      <div>
                        <label className={labelCls}>Date</label>
                        <IndianDateInput
                          id="return-material-date"
                          name="returnDate"
                          value={returnForm.returnDate}
                          onChange={(v) => updateReturnForm({ returnDate: v })}
                          min={projectStartKey || undefined}
                          max={toApiDateFormat(new Date())}
                          className="py-2.5 sm:text-sm"
                        />
                      </div>
                    </div>
                    <p className={`text-[11px] -mt-2 px-0.5 ${overMax ? 'text-rose-400' : 'text-gray-400'}`}>
                      Up to {Number(roundToTwo(g.returnable))} {g.unit || 'pcs'} can be transferred
                      {' '}(issued {Number(roundToTwo(g.qty))}
                      {g.returned > 0 ? `, ${Number(roundToTwo(g.returned))} already transferred` : ''}
                      {g.billed > 0 ? `, ${Number(roundToTwo(g.billed))} invoiced` : ''}).
                    </p>

                    {est.cost > 0 && (
                      <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-gray-400">Cost (excl. GST)</span>
                          <span className="font-mono text-slate-900">{formatPaise(est.cost)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-400">GST {PROJECT_GST_RATE}%</span>
                          <span className="font-mono text-slate-900">{formatPaise(est.gst)}</span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-gray-200">
                          <span className="text-slate-900">Value (incl. GST)</span>
                          <span className="font-mono text-[#FFC14D]">{formatPaise(est.value)}</span>
                        </div>
                        <p className="text-[11px] text-gray-400 pt-0.5">
                          Valued at the price it was issued at. This comes off {project.name}&apos;s material cost.
                        </p>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                      <button
                        type="button"
                        disabled={submittingReturn}
                        onClick={closeReturnModal}
                        className="px-4 py-2.5 rounded-xl text-sm text-gray-400 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingReturn || qty <= 0 || overMax}
                        className="px-6 py-2.5 rounded-xl bg-[#FFB82E] hover:bg-[#FFC14D] text-[#1A1B1E] font-medium text-sm transition-all inline-flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Transfer material
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>

            <ConfirmationModal
              isOpen={isReturnConfirmOpen}
              onClose={() => !submittingReturn && setIsReturnConfirmOpen(false)}
              onConfirm={handleConfirmReturn}
              isLoading={submittingReturn}
              isDanger={false}
              title="Transfer material?"
              confirmText="Yes, transfer"
              message={`Transfer ${Number(roundToTwo(qty))} ${g.unit || 'pcs'} of ${g.name} ${destText}? ${formatPaise(
                est.cost
              )} (excl. GST) comes off ${project.name}'s material cost. This can't be undone.`}
            />
          </>
        );
      })()}

      {/* ISSUE MATERIAL MODAL */}
      {isMaterialModalOpen && (() => {
        const rows = issueLines.map((l) => {
          const prod = findProduct(l.productId);
          const qty = Number(l.quantity) || 0;
          const cost = prod ? roundToTwo(qty * Number(prod.costPrice || 0)) : 0;
          return { ...l, prod, qty, cost, overStock: prod && qty > prod.currentStock };
        });
        const totalCost = roundToTwo(rows.reduce((s, r) => s + r.cost, 0));
        const totalGst = roundToTwo(totalCost * PROJECT_GST_MULTIPLIER);
        const readyCount = rows.filter((r) => r.prod && r.qty > 0).length;
        const anyOverStock = rows.some((r) => r.overStock);
        const chosenIds = rows.map((r) => r.productId).filter(Boolean);
        const inStock = products.filter((p) => Number(p.currentStock) > 0);
        const canAddRow = inStock.some((p) => !chosenIds.includes(p.id || p._id));
        const inputCls =
          'w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-xs sm:text-sm bg-transparent text-slate-900 placeholder-gray-500 focus:outline-none focus:border-[#FFB82E]/60 transition-colors';
        const labelCls = 'block text-xs text-gray-400 mb-1.5';

        return (
          <div className="fixed inset-0 z-50 overflow-y-auto hide-scrollbar bg-black/60 backdrop-blur-sm animate-fadeIn">
           <div className="min-h-full flex items-center justify-center p-4">
            <div className="bg-white border border-gray-200 rounded-2xl max-w-2xl w-full shadow-2xl relative">
              {/* Header */}
              <div className="flex items-start justify-between px-6 pt-5 pb-1">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Issue material</h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    from the store to <span className="text-slate-700">{project.name}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMaterialModalOpen(false)}
                  disabled={submittingMaterial}
                  className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-400 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <FaTimes className="text-xs" />
                </button>
              </div>

              <form onSubmit={handleIssueSubmit} className="px-6 pt-4 pb-5 space-y-4">
                {materialModalError && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs flex items-center gap-2">
                    <FaExclamationTriangle className="flex-shrink-0" />
                    <span>{materialModalError}</span>
                  </div>
                )}

                <div className="w-full sm:w-48">
                  <label className={labelCls}>Date</label>
                  <IndianDateInput
                    id="issue-material-date"
                    name="issueDate"
                    value={issueDate}
                    onChange={setIssueDate}
                    className="py-2.5 sm:text-sm"
                  />
                </div>

                {inStock.length === 0 && (
                  <p className="py-3 text-center text-sm text-gray-400">Nothing is in stock right now.</p>
                )}

                {/* Item rows */}
                <div className={`space-y-2 ${inStock.length === 0 ? 'hidden' : ''}`}>
                  <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_120px_110px_32px] gap-2 text-xs text-gray-400 px-0.5">
                    <span>Material</span>
                    <span>Quantity</span>
                    <span className="text-right">Cost</span>
                    <span></span>
                  </div>
                  {rows.map((r) => (
                    <div key={r.key}>
                      <div className="grid grid-cols-[minmax(0,1fr)_120px_110px_32px] gap-2 items-center">
                        <FilterSelect
                          size="md"
                          searchable
                          value={r.productId}
                          placeholder="Choose from inventory"
                          options={inStock
                            .filter((p) => (p.id || p._id) === r.productId || !chosenIds.includes(p.id || p._id))
                            .map((p) => ({
                              value: p.id || p._id,
                              label: p.name,
                              searchText: p.sku,
                              hint: `${p.currentStock} ${p.unit || 'pcs'}`,
                            }))}
                          onChange={(v) => updateIssueLine(r.key, { productId: v })}
                        />
                        <div className="relative">
                          <input
                            type="number"
                            min="0.0001"
                            step="any"
                            value={r.quantity}
                            onChange={(e) => updateIssueLine(r.key, { quantity: e.target.value })}
                            placeholder="0"
                            className={`${inputCls} pr-11 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
                              r.overStock ? 'border-rose-500/60' : ''
                            }`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{r.prod?.unit || 'pcs'}</span>
                        </div>
                        <span className="text-right font-mono text-xs sm:text-sm text-slate-900">{r.cost > 0 ? formatPaise(r.cost) : '-'}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setIssueLines((prev) => (prev.length === 1 ? [newIssueLine()] : prev.filter((x) => x.key !== r.key)))
                          }
                          className="w-8 h-8 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                          title="Remove"
                        >
                          <FaTimes className="text-xs" />
                        </button>
                      </div>
                      {r.prod && (
                        <p className={`text-[11px] mt-1 px-0.5 ${r.overStock ? 'text-rose-400' : 'text-gray-400'}`}>
                          {r.overStock ? 'Not enough stock. ' : ''}
                          {r.prod.currentStock} {r.prod.unit || 'pcs'} available · {formatPaise(r.prod.costPrice)} each
                        </p>
                      )}
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => setIssueLines((prev) => [...prev, newIssueLine()])}
                    disabled={!canAddRow}
                    title={canAddRow ? 'Add another material' : 'No other materials in stock'}
                    className="text-xs text-[#FFC14D] hover:text-[#FFB82E] inline-flex items-center gap-1.5 pt-1 cursor-pointer disabled:opacity-40"
                  >
                    <FaPlus className="text-[10px]" />
                    Add another material
                  </button>
                </div>

                {/* Totals */}
                {totalCost > 0 && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Cost (excl. GST)</span>
                      <span className="font-mono text-slate-900">{formatPaise(totalCost)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">GST {PROJECT_GST_RATE}%</span>
                      <span className="font-mono text-slate-900">{formatPaise(totalGst)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-gray-200">
                      <span className="text-slate-900">Value (incl. GST)</span>
                      <span className="font-mono text-[#FFC14D]">{formatPaise(totalCost + totalGst)}</span>
                    </div>
                    <p className="text-[11px] text-gray-400 pt-0.5">Only the cost excl. GST is taken from the project budget.</p>
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    disabled={submittingMaterial}
                    onClick={() => setIsMaterialModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl text-sm text-gray-400 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingMaterial || readyCount === 0 || anyOverStock}
                    className="px-6 py-2.5 rounded-xl bg-[#FFB82E] hover:bg-[#FFC14D] text-[#1A1B1E] font-medium text-sm transition-all inline-flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {submittingMaterial && <FaSpinner className="animate-spin text-xs" />}
                    {submittingMaterial ? 'Issuing...' : readyCount > 1 ? `Issue ${readyCount} materials` : 'Issue material'}
                  </button>
                </div>
              </form>
            </div>
           </div>
          </div>
        );
      })()}

      {/* ADD EXPENSE MODAL */}
      {isExpenseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                  <FaReceipt className="text-blue-600" />
                  <span>Add project expense</span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Record operational cost for <span className="font-bold text-slate-800">{project.name}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 text-sm"
              >
                <FaTimes />
              </button>
            </div>

            {expenseModalError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold flex items-center space-x-2">
                <FaExclamationTriangle className="text-red-500 flex-shrink-0" />
                <span>{expenseModalError}</span>
              </div>
            )}

            <form onSubmit={handleExpenseSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Expense Category <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) => setExpenseForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold focus:outline-none focus:border-blue-500 bg-gray-50/50 text-slate-900"
                    required
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Expense Amount (₹) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="e.g. 15000"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold focus:outline-none focus:border-blue-500 bg-gray-50/50"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Expense Description <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="e.g. Sand transportation from supplier to site"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold focus:outline-none focus:border-blue-500 bg-gray-50/50"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Vendor / Party Name</label>
                  <input
                    type="text"
                    value={expenseForm.vendorName}
                    onChange={(e) => setExpenseForm((prev) => ({ ...prev, vendorName: e.target.value }))}
                    placeholder="e.g. ABC Transport"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500 bg-gray-50/50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Bill / Voucher Number</label>
                  <input
                    type="text"
                    value={expenseForm.billNumber}
                    onChange={(e) => setExpenseForm((prev) => ({ ...prev, billNumber: e.target.value }))}
                    placeholder="e.g. TR-102"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500 bg-gray-50/50"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700">Expense Date</label>
                  {expenseForm.expenseDate && (
                    <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                      {formatDateToIndian(expenseForm.expenseDate)}
                    </span>
                  )}
                </div>
                <input
                  type="date"
                  value={expenseForm.expenseDate}
                  onChange={(e) => setExpenseForm((prev) => ({ ...prev, expenseDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500 bg-gray-50/50"
                />
                <div className="mt-1 flex items-center justify-between text-[11px] text-gray-400">
                  <span>Standard Indian format: <strong>DD/MM/YYYY</strong></span>
                  {expenseForm.expenseDate && (
                    <span className="text-slate-600 font-medium">
                      Display: <strong className="text-blue-700">{formatDateToIndian(expenseForm.expenseDate)}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Notes / Remarks</label>
                <input
                  type="text"
                  value={expenseForm.notes}
                  onChange={(e) => setExpenseForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional site expense notes"
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500 bg-gray-50/50"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={submittingExpense}
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 hover:bg-gray-100 text-gray-700 font-bold text-xs rounded-xl transition-all disabled:opacity-50 bg-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingExpense}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-md transition-all flex items-center space-x-1.5 disabled:opacity-50"
                >
                  {submittingExpense ? (
                    <>
                      <FaSpinner className="animate-spin text-xs" />
                      <span>Recording Expense...</span>
                    </>
                  ) : (
                    <>
                      <FaCheck className="text-xs" />
                      <span>Confirm Add Expense</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN EXISTING LABOUR MODAL */}
      <AssignLabourModal
        isOpen={isAssignLabourModalOpen}
        onClose={() => setIsAssignLabourModalOpen(false)}
        onSuccess={(assignedLabour) => {
          setIsAssignLabourModalOpen(false);
          toast.success(
            assignKind === 'CONTRACTOR'
              ? `Contractor "${assignedLabour?.name || 'contractor'}" assigned to project successfully.`
              : `Labour worker "${assignedLabour?.name || 'worker'}" assigned to project successfully.`
          );
          fetchData();
        }}
        project={project}
        kind={assignKind}
      />

      {/* DELETE EXPENSE */}
      <ConfirmationModal
        isOpen={Boolean(expenseToDelete)}
        onClose={() => setExpenseToDelete(null)}
        onConfirm={handleConfirmDeleteExpense}
        title="Delete expense"
        confirmText="Delete"
        cancelText="Cancel"
        isDanger={true}
        isLoading={isDeletingExpense}
        message={
          <div className="space-y-2">
            <p className="text-gray-800 text-sm font-medium">
              Delete <span className="font-bold text-gray-900">{expenseToDelete?.description}</span> of{' '}
              <span className="font-bold text-gray-900">{formatPaise(expenseToDelete?.amount)}</span>?
            </p>
            <p className="text-xs text-gray-500 font-normal">
              {categoryLabel(expenseToDelete?.category)} on {formatDateShortMonth(expenseToDelete?.expenseDate, '-')}. This can't be undone.
            </p>
          </div>
        }
      />

      {/* STOP CONTRACTOR: ends only this project's contract */}
      <ConfirmationModal
        isOpen={Boolean(contractorToStop)}
        onClose={() => setContractorToStop(null)}
        onConfirm={handleConfirmStopContractor}
        title="Stop contractor"
        confirmText="Stop"
        cancelText="Cancel"
        isDanger={true}
        isLoading={isStoppingContractor}
        message={
          <div className="space-y-2">
            <p className="text-gray-800 text-sm font-medium">
              Stop <span className="font-bold text-gray-900">{contractorToStop?.name}</span> on{' '}
              <span className="font-bold text-gray-900">{project?.name}</span>?
            </p>
            <p className="text-xs text-gray-500 font-normal">
              The contract of {formatRupees(contractorToStop?.contractAmount ?? contractorToStop?.totalEarned)} still counts.
              His other projects are not affected.
            </p>
          </div>
        }
      />

      {/* EDIT CONTRACT: change a contractor's area / rate on this project */}
      {contractToEdit && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn"
          style={{ margin: 0 }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm border border-gray-200 animate-scaleUp" role="dialog" aria-modal="true">
            <div className="flex items-start justify-between px-6 pt-5 pb-1">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Edit contract</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {contractToEdit.name} on <span className="text-slate-700">{project?.name}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContractToEdit(null)}
                disabled={isSavingContract}
                className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-400 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close"
              >
                <FaTimes className="text-xs" />
              </button>
            </div>
            <form onSubmit={handleSaveContract} className="px-6 pt-4 pb-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-contract-area" className="block text-xs text-gray-400 mb-1.5">Area (sq ft)</label>
                  <input
                    id="edit-contract-area"
                    type="number"
                    min="0"
                    step="any"
                    value={contractForm.areaSqFt}
                    onChange={(e) => {
                      setContractForm((f) => ({ ...f, areaSqFt: e.target.value }));
                      setContractFormError('');
                    }}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-mono text-slate-900 bg-transparent focus:outline-none focus:border-[#FFB82E]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-contract-rate" className="block text-xs text-gray-400 mb-1.5">Rate (₹/sq ft)</label>
                  <input
                    id="edit-contract-rate"
                    type="number"
                    min="0"
                    step="any"
                    value={contractForm.ratePerSqFt}
                    onChange={(e) => {
                      setContractForm((f) => ({ ...f, ratePerSqFt: e.target.value }));
                      setContractFormError('');
                    }}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-mono text-slate-900 bg-transparent focus:outline-none focus:border-[#FFB82E]"
                  />
                </div>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-[#FFB82E]/10 border border-[#FFB82E]/30 text-sm font-mono text-slate-900">
                New total:{' '}
                <span className="text-[#FFC14D] font-semibold">
                  {formatPaise((Number(contractForm.areaSqFt) || 0) * (Number(contractForm.ratePerSqFt) || 0))}
                </span>
                <div className="text-[11px] text-gray-400 font-sans mt-0.5">
                  Was {formatPaise(contractToEdit.contractAmount)}
                </div>
              </div>
              {contractFormError && <p className="text-rose-400 text-[11px]">{contractFormError}</p>}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setContractToEdit(null)}
                  disabled={isSavingContract}
                  className="px-4 py-2.5 rounded-xl text-sm text-gray-400 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingContract}
                  className="px-6 py-2.5 rounded-xl bg-[#FFB82E] hover:bg-[#FFC14D] text-[#1A1B1E] font-medium disabled:opacity-40 text-sm transition-all inline-flex items-center gap-2 cursor-pointer"
                >
                  {isSavingContract && <FaSpinner className="animate-spin text-xs" />}
                  {isSavingContract ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LABOUR FORM MODAL (Edit Labour) */}
      <LabourFormModal
        isOpen={isLabourModalOpen}
        onClose={() => {
          setIsLabourModalOpen(false);
          setActiveLabour(null);
        }}
        onSuccess={handleLabourModalSuccess}
        mode={labourModalMode}
        labour={activeLabour}
        defaultProjectId={project?.id || project?._id || ''}
        projectName={project?.name || ''}
      />

      {/* RECORD PAYMENT MODAL */}
      <LabourPaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => {
          setIsPaymentModalOpen(false);
          setPaymentLabour(null);
        }}
        onSuccess={(message) => {
          toast.success(message);
          fetchData();
        }}
        labour={paymentLabour}
      />

      {/* EDIT PROJECT POPUP (same one the Projects list uses) */}
      <ProjectFormModal
        isOpen={isEditModalOpen}
        project={project}
        onClose={() => setIsEditModalOpen(false)}
        onSuccess={() => {
          setIsEditModalOpen(false);
          fetchData();
        }}
      />

      {/* STOP LABOUR: stop date defaults to today and can be moved within the project timeline */}
      <StopDateModal
        isOpen={isStopModalOpen}
        onClose={() => {
          setIsStopModalOpen(false);
          setLabourToStop(null);
        }}
        onConfirm={handleConfirmStopLabour}
        isLoading={isStopping}
        mode="stop"
        name={labourToStop?.name}
        startDate={labourToStop?.assignmentStartDate || labourToStop?.startDate}
        minDate={toApiDateFormat(labourToStop?.assignmentStartDate || labourToStop?.startDate) || null}
        maxDate={endKey && endKey < toApiDateFormat(new Date()) ? endKey : toApiDateFormat(new Date())}
        dailyWage={labourToStop?.dailyWage}
      />

    </div>
  );
};

export default ProjectDetails;
