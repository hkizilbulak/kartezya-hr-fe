import React, { useState, useEffect, useRef } from 'react';
import { Modal, Form, Alert, Button, Row, Col } from 'react-bootstrap';
import { LeaveRequest } from '@/models/hr/hr-models';
import { leaveRequestService } from '@/services/leave-request.service';
import { lookupService } from '@/services/lookup.service';
import { translateErrorMessage } from '@/helpers/ErrorUtils';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'react-toastify';
import LoadingOverlay from '@/components/LoadingOverlay';
import FormDateField from '@/components/FormDateField';
import FormSelectField from '@/components/FormSelectField';

interface LeaveRequestModalProps {
  show: boolean;
  onHide: () => void;
  onSave: () => void;
  leaveRequest?: LeaveRequest | null;
  isEdit?: boolean;
}

const LeaveRequestModal: React.FC<LeaveRequestModalProps> = ({
  show,
  onHide,
  onSave,
  leaveRequest = null,
  isEdit = false
}) => {
  const { user } = useAuth();

  const [formData, setFormData] = useState({
    leaveTypeId: '',
    startDate: '',
    endDate: '',
    isStartDateFullDay: true,
    isFinishDateFullDay: true,
    reason: '',
    teamApprovalReceived: false,
    managerApprovalReceived: false
  });
  const [leaveTypes, setLeaveTypes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{[key: string]: string}>({});
  const [calculatedDays, setCalculatedDays] = useState(0);
  const [generalError, setGeneralError] = useState<string>('');

  const selectedLeaveType = leaveTypes.find(t => t.id.toString() === formData.leaveTypeId);
  const limitAmount = selectedLeaveType?.limit_amount;
  const hasFixedLimit = limitAmount !== null && limitAmount !== undefined && limitAmount > 0;

  useEffect(() => {
    if (show) {
      fetchLeaveTypes();
    }
  }, [show]);

  useEffect(() => {
    if (show && isEdit && leaveRequest && leaveTypes.length > 0) {
      const leaveTypeId = (leaveRequest.leave_type_id || leaveRequest.leave_type?.id)?.toString() || '';
      
      const startDateStr = (leaveRequest.start_date || leaveRequest.start_date)?.split('T')[0] || '';
      const endDateStr = (leaveRequest.end_date || leaveRequest.end_date)?.split('T')[0] || '';
      
      setFormData({
        leaveTypeId: leaveTypeId,
        startDate: startDateStr,
        endDate: endDateStr,
        isStartDateFullDay: leaveRequest.is_start_date_full_day !== undefined ? leaveRequest.is_start_date_full_day : (leaveRequest.is_finish_date_full_day ?? true),
        isFinishDateFullDay: leaveRequest.is_finish_date_full_day !== undefined ? leaveRequest.is_finish_date_full_day : (leaveRequest.is_finish_date_full_day ?? true),
        reason: leaveRequest.reason || '',
        teamApprovalReceived: false,
        managerApprovalReceived: false
      });
      setFieldErrors({});
    }
  }, [show, leaveRequest, isEdit, leaveTypes]);

  const lastCalcParams = useRef<string>('');

  // Handle fresh form initialization completely separately
  useEffect(() => {
    if (show && !isEdit) {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      
      lastCalcParams.current = '';
      setFormData({
        leaveTypeId: '',
        startDate: todayStr,
        endDate: todayStr,
        isStartDateFullDay: true,
        isFinishDateFullDay: true,
        reason: '',
        teamApprovalReceived: false,
        managerApprovalReceived: false
      });
      setCalculatedDays(0);
      setFieldErrors({});
    }
  }, [show, isEdit]);

  useEffect(() => {
    if (!show) {
      lastCalcParams.current = '';
      return;
    }
    if (!formData.startDate) return;

    const paramKey = hasFixedLimit 
      ? `fixed|${formData.startDate}|${limitAmount}|${formData.isStartDateFullDay}|${formData.isFinishDateFullDay}`
      : `range|${formData.startDate}|${formData.endDate}|${formData.isStartDateFullDay}|${formData.isFinishDateFullDay}`;

    if (lastCalcParams.current === paramKey) return;
    
    // Only set as fetched if we actually have enough data to calculate
    if (!hasFixedLimit && !formData.endDate) return;

    let isCancelled = false;

    const calculateDatesOrDays = async () => {
      lastCalcParams.current = paramKey;
      try {
        if (hasFixedLimit) {
          // Calculate end date based on fixed days limit
          const startDateIso = new Date(formData.startDate).toISOString();
          const response = await leaveRequestService.calculateEndDate(
            startDateIso,
            limitAmount,
            formData.isStartDateFullDay,
            formData.isFinishDateFullDay
          );

          if (isCancelled) return;
          
          if (response.data && response.data.end_date) {
            const newEndDateStr = response.data.end_date.split('T')[0];
            if (formData.endDate !== newEndDateStr) {
               setFormData(prev => ({ ...prev, endDate: newEndDateStr }));
            }
            setCalculatedDays(response.data.working_days !== undefined ? response.data.working_days : limitAmount);
          }
        } else if (formData.endDate) {
          // Normal working days calculation
          const startDate = new Date(formData.startDate);
          const endDate = new Date(formData.endDate);
          
          const response = await leaveRequestService.calculateWorkingDays(
            startDate.toISOString(),
            endDate.toISOString(),
            formData.isStartDateFullDay,
            formData.isFinishDateFullDay
          );

          if (isCancelled) return;
          
          if (response.data && response.data.working_days !== undefined) {
            setCalculatedDays(response.data.working_days);
          } else {
            setCalculatedDays(0);
          }
        }
      } catch (error) {
        if (isCancelled) return;
        setCalculatedDays(0);
        if (formData.startDate && formData.endDate && !hasFixedLimit) {
          const startDate = new Date(formData.startDate);
          const endDate = new Date(formData.endDate);
          
          if (startDate <= endDate) {
            const timeDiff = endDate.getTime() - startDate.getTime();
            const daysDiff = Math.ceil(timeDiff / (1000 * 3600 * 24)) + 1;
            setCalculatedDays(daysDiff);
          }
        }
      }
    };
    
    calculateDatesOrDays();

    return () => {
      isCancelled = true;
    };
  }, [formData.startDate, formData.endDate, formData.isStartDateFullDay, formData.isFinishDateFullDay, formData.leaveTypeId, hasFixedLimit, limitAmount, show]);

  const fetchLeaveTypes = async () => {
    try {
      const response = await lookupService.getLeaveTypesLookup();
      const types = response.data || [];
      setLeaveTypes(types);
    } catch (error) {
      console.error('Error fetching leave types:', error);
      toast.error('İzin türleri yüklenemedi');
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    
    if (type === 'checkbox') {
      setFormData(prev => ({
        ...prev,
        [name]: (e.target as HTMLInputElement).checked
      }));
    } else if (name === 'startDate') {
      setFormData(prev => ({
        ...prev,
        startDate: value,
        // Bitiş tarihi başlangıçtan önceyse bitiş tarihini de güncelle
        endDate: prev.endDate && prev.endDate < value ? value : prev.endDate,
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }

    if (fieldErrors[name]) {
      setFieldErrors(prev => ({
        ...prev,
        [name]: ''
      }));
    }
  };

  const validateForm = (): boolean => {
    const errors: {[key: string]: string} = {};

    if (!formData.leaveTypeId.trim()) {
      errors['leaveTypeId'] = 'İzin türü seçiniz';
    }
    if (!formData.startDate) {
      errors['startDate'] = 'Başlangıç tarihi seçiniz';
    }
    if (!formData.endDate) {
      errors['endDate'] = 'Bitiş tarihi seçiniz';
    }

    if (formData.startDate && formData.endDate) {
      const startDate = new Date(formData.startDate);
      const endDate = new Date(formData.endDate);
      
      if (startDate > endDate) {
        errors['endDate'] = 'Bitiş tarihi başlangıç tarihinden sonra olmalıdır';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setLoading(true);
    setGeneralError('');

    try {
      const startDate = new Date(formData.startDate);
      const endDate = new Date(formData.endDate);

      const submitData = {
        leave_type_id: parseInt(formData.leaveTypeId),
        start_date: startDate.toISOString(),
        end_date: endDate.toISOString(),
        is_start_date_full_day: formData.isStartDateFullDay,
        is_finish_date_full_day: formData.isFinishDateFullDay,
        reason: formData.reason.trim() || undefined,
      };

      if (isEdit && leaveRequest) {
        await leaveRequestService.update(leaveRequest.id, submitData);
        toast.success('İzin talebi başarıyla güncellendi');
      } else {
        await leaveRequestService.create(submitData);
        toast.success('İzin talebi başarıyla oluşturuldu');
      }
      onSave();
      onHide();
    } catch (error: any) {
      let errorMessage = '';

      if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      } else if (error.response?.data?.error) {
        errorMessage = error.response.data.error;
      } else if (error.response?.data) {
        errorMessage = typeof error.response.data === 'string' ? error.response.data : JSON.stringify(error.response.data);
      } else if (error.message) {
        errorMessage = error.message;
      } else {
        errorMessage = 'Bir hata oluştu';
      }

      const translatedError = translateErrorMessage(errorMessage);
      toast.error(translatedError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide} size="lg" centered>
      <div className="position-relative">
        <LoadingOverlay show={loading} message="Kaydediliyor..." />

        <Modal.Header closeButton>
          <Modal.Title className="fw-600">
            {isEdit ? 'İzin Talebini Düzenle' : 'Yeni İzin Talebi'}
          </Modal.Title>
        </Modal.Header>

        <Form onSubmit={handleSubmit}>
          <Modal.Body className="pt-3">
            {/* Leave Type */}
            <Form.Group className="mb-3">
              <Form.Label>
                İzin Türü <span className="text-danger">*</span>
              </Form.Label>
              <FormSelectField
                name="leaveTypeId"
                value={formData.leaveTypeId}
                onChange={(e: any) => {
                  const newLeaveTypeId = e.target.value;
                  const selectedType = leaveTypes.find(t => t.id.toString() === newLeaveTypeId);
                  const newLimitAmount = selectedType?.limit_amount;
                  const newHasFixedLimit = newLimitAmount !== null && newLimitAmount !== undefined && newLimitAmount > 0;

                  setFormData(prev => ({
                    ...prev,
                    leaveTypeId: newLeaveTypeId,
                    // Yalnızca sabit limitli bir izin türünden limitsiz bir türe geçildiğinde otomatik hesaplanan bitiş tarihini sıfırla
                    ...(hasFixedLimit && !newHasFixedLimit ? { endDate: prev.startDate } : {})
                  }));

                  if (fieldErrors.leaveTypeId) {
                    setFieldErrors(prev => ({
                      ...prev,
                      leaveTypeId: ''
                    }));
                  }
                }}
                isInvalid={!!fieldErrors.leaveTypeId}
              >
                <option value="">İzin türü seçiniz</option>
                {leaveTypes.map((type) => (
                  <option key={type.id} value={type.id.toString()}>
                    {type.name}
                  </option>
                ))}
              </FormSelectField>
              {fieldErrors.leaveTypeId && (
                <div className="text-danger mt-1" style={{ fontSize: '0.875rem' }}>
                  {fieldErrors.leaveTypeId}
                </div>
              )}
              {formData.leaveTypeId && leaveTypes.find(t => t.id.toString() === formData.leaveTypeId)?.description && (
                <div className="mt-2" style={{ fontSize: '0.875rem', color: '#6c757d', opacity: 0.8 }}>
                  {leaveTypes.find(t => t.id.toString() === formData.leaveTypeId)?.description}
                </div>
              )}
            </Form.Group>

            <Row>
              <Col md={6}>
                <Form.Group className="mb-3">
                  <FormDateField
                    label="Başlangıç Tarihi"
                    name="startDate"
                    value={formData.startDate}
                    onChange={handleInputChange}
                    isInvalid={!!fieldErrors.startDate}
                    errorMessage={fieldErrors.startDate}
                    required={true}
                  />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group className="mb-3">
                  <div style={{ marginTop: '32px' }}>
                    <Form.Check
                      type="checkbox"
                      name="isStartDateFullDay"
                      id="isStartDateFullDay"
                      label="Tam gün"
                      checked={formData.isStartDateFullDay}
                      onChange={(e) => setFormData(prev => ({ ...prev, isStartDateFullDay: e.target.checked }))}
                    />
                  </div>
                </Form.Group>
              </Col>
            </Row>

            <Row>
              <Col md={6}>
                <Form.Group className="mb-3">
                  <FormDateField
                    label="Bitiş Tarihi"
                    name="endDate"
                    value={formData.endDate}
                    onChange={handleInputChange}
                    isInvalid={!!fieldErrors.endDate}
                    errorMessage={fieldErrors.endDate}
                    required={true}
                    disabled={hasFixedLimit}
                  />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group className="mb-3">
                  <div style={{ marginTop: '32px' }}>
                    <Form.Check
                      type="checkbox"
                      name="isFinishDateFullDay"
                      id="isFinishDateFullDay"
                      label="Tam gün"
                      checked={formData.isFinishDateFullDay}
                      onChange={(e) => setFormData(prev => ({ ...prev, isFinishDateFullDay: e.target.checked }))}
                    />
                  </div>
                </Form.Group>
              </Col>
            </Row>

            {/* Calculated Days */}
            {calculatedDays > 0 && (
              <Alert variant="info" className="mb-3">
                <strong>Toplam Gün:</strong> {calculatedDays} gün
              </Alert>
            )}

            {/* Team Approval Checkbox */}
            <Form.Group className="mb-3">
              <Form.Check
                type="checkbox"
                name="teamApprovalReceived"
                id="teamApprovalReceived"
                label={<span>Ekip onayı alındı <span className="text-danger">*</span></span>}
                checked={formData.teamApprovalReceived}
                onChange={(e) => setFormData(prev => ({ ...prev, teamApprovalReceived: e.target.checked }))}
              />
              <Form.Check
                type="checkbox"
                name="managerApprovalReceived"
                id="managerApprovalReceived"
                label={<span>Yönetici onayı alındı <span className="text-danger">*</span></span>}
                checked={formData.managerApprovalReceived}
                onChange={(e) => setFormData(prev => ({ ...prev, managerApprovalReceived: e.target.checked }))}
                className="mt-2"
              />
            </Form.Group>

            {/* Reason */}
            <Form.Group className="mb-3">
              <Form.Label>İzin Nedeni (İsteğe Bağlı)</Form.Label>
              <Form.Control
                as="textarea"
                rows={3}
                name="reason"
                value={formData.reason}
                onChange={handleInputChange}
                placeholder="İzin talebinizin nedenini yazınız"
                size="sm"
              />
            </Form.Group>

            {selectedLeaveType?.is_required_document && (
              <Alert variant="info">
                <strong>Bilgi: </strong> Bu izin türü için döküman eklemek zorunludur. İzin kaydedildikten sonra döküman eklenebilir.
              </Alert>
            )}
          </Modal.Body>

          <Modal.Footer>
            <Button variant="secondary" onClick={onHide} disabled={loading}>
              İptal
            </Button>
            <Button 
              variant="primary"
              type="submit"
              disabled={loading || !formData.teamApprovalReceived || !formData.managerApprovalReceived || calculatedDays === 0}
            >
              {loading ? 'Kaydediliyor...' : isEdit ? 'Güncelle' : 'Talep Oluştur'}
            </Button>
          </Modal.Footer>
        </Form>
      </div>
    </Modal>
  );
};

export default LeaveRequestModal;