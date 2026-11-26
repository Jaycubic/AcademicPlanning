// src/components/annexureStudentCourses/PopulationCriteriaModal.jsx
import React, { useEffect, useState } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  ModalFooter, VStack, Checkbox, Button, useToast, Text,
} from '@chakra-ui/react';
import { annexureStudentCoursesService } from '../../../../services/annexureStudentCoursesService';

export default function PopulationCriteriaModal({ isOpen, onClose, onPopulationStarted }) {
  const [criteria, setCriteria] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!isOpen) return;
    const load = async () => {
      setIsLoading(true);
      try {
        const fetched = await annexureStudentCoursesService.getCriteria();
        setCriteria(fetched);
      } catch (error) {
        toast({ title: 'Error', description: 'Failed to load criteria', status: 'error', duration: 3000 });
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [isOpen, toast]);

  const handleCriteriaChange = async (id, enabled) => {
    try {
      await annexureStudentCoursesService.updateCriteria(id, enabled);
      setCriteria(prev => prev.map(c => (c.id === id ? { ...c, enabled } : c)));
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to update criteria', status: 'error', duration: 3000 });
    }
  };

  const handleStartPopulation = async () => {
    setIsStarting(true);
    try {
      const result = await annexureStudentCoursesService.populate();
      toast({
        title: 'Course allocation started',
        description: `Job queued (ID: ${result.jobId}). You'll be notified when it completes.`,
        status: 'success', duration: 5000,
      });
      onPopulationStarted?.(result.jobId);
      onClose();
    } catch (error) {
      toast({
        title: 'Could not start course allocation',
        description: error.response?.data?.message || error.message,
        status: 'error', duration: 4000,
      });
    } finally {
      setIsStarting(false);
    }
  };

  const enabledCount = criteria.filter(c => c.enabled).length;

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Manage Population Criteria</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Text fontSize="13px" color="gray.500" mb={3}>
            Choose which academic years to include in the next course allocation run.
            Leaving everything unchecked allocates all available data.
          </Text>
          <VStack spacing={3} align="stretch">
            {isLoading ? (
              <Text fontSize="sm" color="gray.500">Loading criteria...</Text>
            ) : criteria.length === 0 ? (
              <Text fontSize="sm" color="gray.500">No academic years found yet.</Text>
            ) : (
              criteria.map((item) => (
                <Checkbox
                  key={item.id}
                  isChecked={item.enabled}
                  onChange={(e) => handleCriteriaChange(item.id, e.target.checked)}
                >
                  {item.academic_year}
                </Checkbox>
              ))
            )}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button variant="outline" mr={3} onClick={onClose}>Close</Button>
          <Button colorScheme="blue" onClick={handleStartPopulation} isLoading={isStarting}>
            {enabledCount > 0 ? `Run Allocation (${enabledCount} years)` : 'Run Allocation (all data)'}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
