// Code/src/components/planning/workflow/electives/ImportWizard.jsx
import React, { useState, useCallback } from 'react';
import {
  Box,
  VStack,
  HStack,
  Heading,
  Text,
  Button,
  RadioGroup,
  Radio,
  Alert,
  AlertIcon,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Spinner,
  useToast,
  Divider,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
} from '@chakra-ui/react';

import { electivesService } from '../../../../../services/planning/electivesService';
import { workflowStageService } from '../../../../../services/planning/workflowStageService';

export function ImportWizard({ cycleId, onImportComplete }) {
  const toast = useToast();

  const [importMethod, setImportMethod] = useState('sheet'); // 'sheet' | 'upload'
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState('MATCHED');
  const [isCommitting, setIsCommitting] = useState(false);
  const [isDownloadingStagedRows, setIsDownloadingStagedRows] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleSheetImport = async () => {
    setIsImporting(true);
    try {
      const res = await electivesService.importFromSheet(cycleId);
      setImportResult(res.data);
      setPreview(res.data);
      toast({
        title: 'Sheet imported successfully',
        description: `${res.data.rowCount} rows staged`,
        status: 'success',
        duration: 3000,
      });
    } catch (e) {
      toast({
        title: 'Sheet import failed',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleDownloadStagedRows = async () => {
    if (!importResult?.importId) return;
    setIsDownloadingStagedRows(true);
    try {
      await workflowStageService.downloadExport(cycleId, 'ELECTIVE_IMPORT', {
        importId: importResult.importId,
      });
    } catch (e) {
      toast({
        title: 'Staged rows download failed',
        description: e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsDownloadingStagedRows(false);
    }
  };

  const handleFileUpload = async (file) => {
    setIsImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch(`/api/planning/cycles/${cycleId}/electives/import/upload`, {
        method: 'POST',
        headers: {
          Authorization: localStorage.getItem('token') || '',
        },
        body: formData,
      });

      const data = await res.json();
      setImportResult(data.data);
      setPreview(data.data);
      toast({
        title: 'File imported successfully',
        description: `${data.data.rowCount} rows staged`,
        status: 'success',
        duration: 3000,
      });
    } catch (e) {
      toast({
        title: 'File upload failed',
        description: e.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handlePreview = async () => {
    if (!importResult?.importId) return;

    try {
      const res = await electivesService.previewImport(cycleId, importResult.importId);
      setPreview(res.data);
    } catch (e) {
      toast({
        title: 'Preview failed',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  const handleCommit = async () => {
    if (!importResult?.importId) return;

    setIsCommitting(true);
    try {
      const res = await electivesService.commitImport(cycleId, importResult.importId, {
        includeStatuses: ['MATCHED'],
      });
      toast({
        title: 'Import committed successfully',
        description: `${res.data.applied} selections applied${res.data.reverted > 0 ? `, ${res.data.reverted} reverted` : ''}`,
        status: 'success',
        duration: 5000,
      });
      setShowConfirm(false);
      onImportComplete?.();
    } catch (e) {
      toast({
        title: 'Commit failed',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsCommitting(false);
    }
  };

  const handleDiscard = async () => {
    if (!importResult?.importId) return;

    try {
      await electivesService.discardImport(cycleId, importResult.importId);
      setImportResult(null);
      setPreview(null);
      toast({
        title: 'Import discarded',
        status: 'info',
        duration: 3000,
      });
    } catch (e) {
      toast({
        title: 'Discard failed',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      MATCHED: 'green',
      NO_STUDENT: 'red',
      INVALID: 'red',
      NOT_ELIGIBLE: 'orange',
      COURSE_DROPPED: 'orange',
      NEGATIVE_CONFLICT: 'red',
      DUPLICATE: 'yellow',
    };
    return colors[status] || 'gray';
  };

  const summary = preview?.summary || {};
  const totalRows = preview?.rowCount || 0;
  const matchedCount = summary.MATCHED || 0;

  return (
    <VStack spacing={4} align="stretch">
      {/* Import Method Selection */}
      <RadioGroup value={importMethod} onChange={setImportMethod}>
        <HStack spacing={4}>
          <Radio value="sheet">Google Sheet</Radio>
          <Radio value="upload">Upload Excel</Radio>
        </HStack>
      </RadioGroup>

      {/* Import Actions */}
      {importMethod === 'sheet' ? (
        <Button
          colorScheme="blue"
          onClick={handleSheetImport}
          isLoading={isImporting}
        >
          Import from Google Sheet
        </Button>
      ) : (
        <Box>
          <input
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              if (e.target.files[0]) {
                handleFileUpload(e.target.files[0]);
              }
            }}
            style={{ display: 'none' }}
            id="file-upload"
          />
          <label htmlFor="file-upload">
            <Button
              as="span"
              colorScheme="blue"
              isLoading={isImporting}
              cursor="pointer"
            >
              Upload Excel File
            </Button>
          </label>
        </Box>
      )}

      {/* Import Results */}
      {preview && (
        <>
          <Divider />
          
          {/* Summary */}
          <Alert status="info" borderRadius="md">
            <AlertIcon />
            <Box flex="1">
              <Text fontWeight="semibold">Import Summary</Text>
              <Text fontSize="sm" display="block" mt={1}>
                Total rows: {totalRows} | Matched: {matchedCount} | Ready to commit
              </Text>
            </Box>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleDiscard}
            >
              Discard
            </Button>
          </Alert>

          {/* Status Breakdown */}
          <VStack spacing={2} align="stretch">
            <Text fontWeight="semibold">Results by Status</Text>
            {Object.entries(summary).map(([status, count]) => (
              <HStack key={status} justify="space-between" p={2} bg="gray.50" borderRadius="md">
                <HStack spacing={2}>
                  <Badge colorScheme={getStatusColor(status)}>{status}</Badge>
                  <Text fontSize="sm">{count} rows</Text>
                </HStack>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setSelectedStatus(status)}
                >
                  View
                </Button>
              </HStack>
            ))}
          </VStack>

          {/* Sample Rows */}
          <Box>
            <HStack justify="space-between" mb={2}>
              <Text fontWeight="semibold">
                Sample: {selectedStatus} rows
              </Text>
            </HStack>
            <Box overflowX="auto" borderWidth="1px" borderRadius="md">
              <Table size="sm">
                <Thead bg="gray.50">
                  <Tr>
                    <Th>Student ID</Th>
                    <Th>Batch</Th>
                    <Th>Course Code</Th>
                    <Th>Credits</Th>
                    <Th>Semester</Th>
                    <Th>Message</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {preview.samples[selectedStatus]?.map((row, idx) => (
                    <Tr key={idx}>
                      <Td>{row.student_id}</Td>
                      <Td>{row.batch}</Td>
                      <Td fontWeight="bold">{row.course_code}</Td>
                      <Td>{row.credits}</Td>
                      <Td>{row.semester}</Td>
                      <Td color={row.message ? 'red.600' : 'inherit'}>
                        {row.message || '—'}
                      </Td>
                    </Tr>
                  ))}
                  {(!preview.samples[selectedStatus] || preview.samples[selectedStatus].length === 0) && (
                    <Tr>
                      <Td colSpan={6} textAlign="center" py={4} color="gray.500">
                        No rows for this status
                      </Td>
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </Box>
          </Box>

          {/* Commit Actions */}
          <HStack justify="flex-end" spacing={3}>
            {importResult?.importId && (
              <Button
                variant="outline"
                onClick={handleDownloadStagedRows}
                isLoading={isDownloadingStagedRows}
              >
                Download Staged Rows
              </Button>
            )}
            <Button
              colorScheme="green"
              onClick={() => setShowConfirm(true)}
              isDisabled={matchedCount === 0}
            >
              Commit {matchedCount} Matched Rows
            </Button>
          </HStack>
        </>
      )}

      {/* Confirmation Modal */}
      <Modal isOpen={showConfirm} onClose={() => setShowConfirm(false)} isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Confirm Import</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={4}>
              <Alert status="warning" borderRadius="md">
                <AlertIcon />
                <Box>
                  <Text fontWeight="semibold">You are about to commit {matchedCount} elective selections</Text>
                  <Text fontSize="sm" mt={1}>
                    This will update the allocation status to SELECTED for matched rows.
                    Prior selections for the same scope will be reverted unless they are FORCED.
                  </Text>
                </Box>
              </Alert>
              <Text fontSize="sm">
                This action is audit-logged and cannot be undone directly.
              </Text>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setShowConfirm(false)}>
              Cancel
            </Button>
            <Button
              colorScheme="green"
              onClick={handleCommit}
              isLoading={isCommitting}
            >
              Confirm Commit
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </VStack>
  );
}
