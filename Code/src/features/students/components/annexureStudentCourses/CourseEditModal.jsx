// src/components/annexureStudentCourses/CourseEditModal.jsx
import React, { useEffect, useState } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  ModalFooter, VStack, FormControl, FormLabel, Input, Button, Text, useToast,
} from '@chakra-ui/react';
import { annexureStudentCoursesService } from '../../../../services/annexureStudentCoursesService';

const EMPTY_FORM = {
  student_id: '', student_name: '', batch: '', academic_year: '', semester: '',
  course_code: '', course_title: '', credits: '', year: '', attribute: '',
  department: '', area: '',
};

export default function CourseEditModal({ isOpen, onClose, record, onSaved }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (record) {
      setForm({
        student_id: record.student_id || '',
        student_name: record.student_name || '',
        batch: record.batch || '',
        academic_year: record.academic_year || '',
        semester: record.semester || '',
        course_code: record.course_code || '',
        course_title: record.course_title || '',
        credits: record.credits || '',
        year: record.year || '',
        attribute: record.attribute || '',
        department: record.department || '',
        area: record.area || '',
      });
    }
  }, [record]);

  const set = (field) => (e) => setForm(prev => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async () => {
    if (!record?.id) return;
    setIsSaving(true);
    try {
      const updated = await annexureStudentCoursesService.updateAnnexureStudentCourse(record.id, form);
      toast({ title: 'Course record updated', status: 'success', duration: 2500 });
      onSaved?.(updated.record || { ...record, ...form });
      onClose();
    } catch (error) {
      toast({
        title: 'Could not save changes',
        description: error.response?.data?.message || error.message,
        status: 'error', duration: 4000,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl">
      <ModalOverlay />
      <ModalContent maxH="90vh" overflowY="auto">
        <ModalHeader>Edit Course Allocation</ModalHeader>
        <ModalCloseButton />
        <ModalBody maxH="60vh" overflowY="auto">
          {record && (
            <VStack spacing={4}>
              <Text fontWeight="bold">{record.course_title}</Text>

              <FormControl>
                <FormLabel>Student ID</FormLabel>
                <Input isReadOnly value={form.student_id} bg="gray.50" />
              </FormControl>
              <FormControl>
                <FormLabel>Student Name</FormLabel>
                <Input isReadOnly value={form.student_name} bg="gray.50" />
              </FormControl>
              <FormControl>
                <FormLabel>Batch</FormLabel>
                <Input isReadOnly value={form.batch} bg="gray.50" />
              </FormControl>
              <FormControl>
                <FormLabel>Academic Year</FormLabel>
                <Input value={form.academic_year} onChange={set('academic_year')} placeholder="Enter academic year" />
              </FormControl>
              <FormControl>
                <FormLabel>Semester</FormLabel>
                <Input value={form.semester} onChange={set('semester')} placeholder="Enter semester" />
              </FormControl>
              <FormControl>
                <FormLabel>Course Code</FormLabel>
                <Input value={form.course_code} onChange={set('course_code')} placeholder="Enter course code" />
              </FormControl>
              <FormControl>
                <FormLabel>Course Title</FormLabel>
                <Input value={form.course_title} onChange={set('course_title')} placeholder="Enter course title" />
              </FormControl>
              <FormControl>
                <FormLabel>Credits</FormLabel>
                <Input value={form.credits} onChange={set('credits')} placeholder="Enter credits" />
              </FormControl>
              <FormControl>
                <FormLabel>Year</FormLabel>
                <Input value={form.year} onChange={set('year')} placeholder="Enter year" />
              </FormControl>
              <FormControl>
                <FormLabel>Attribute</FormLabel>
                <Input value={form.attribute} onChange={set('attribute')} placeholder='e.g. "Core" or "Elective"' />
              </FormControl>
              <FormControl>
                <FormLabel>Department</FormLabel>
                <Input value={form.department} onChange={set('department')} placeholder="Enter department" />
              </FormControl>
              <FormControl>
                <FormLabel>Area</FormLabel>
                <Input value={form.area} onChange={set('area')} placeholder="Enter area" />
              </FormControl>
            </VStack>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="outline" mr={3} onClick={onClose}>Cancel</Button>
          <Button colorScheme="blue" onClick={handleSubmit} isLoading={isSaving}>Save Changes</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
