// src/components/annexureStudentCourses/StudentDetailModal.jsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  Box, Flex, Text, SimpleGrid, Select, FormControl, FormLabel, Table, Thead,
  Tbody, Tr, Th, Td, Badge, IconButton, Tooltip, Spinner, Divider, HStack,
  useToast,
} from '@chakra-ui/react';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { TOKENS, isCore } from '../../../../components/annexureStudentCourses/constants';
import { annexureStudentCoursesService } from '../../../../services/annexureStudentCoursesService';
import CourseEditModal from './CourseEditModal';

const ALL = '__ALL__';

function parseCredits(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function MiniStat({ label, value, accent }) {
  return (
    <Box bg={accent?.soft || '#F8FAFC'} borderRadius="8px" px={4} py={3}>
      <Text fontSize="11px" fontWeight={700} color={accent?.text || TOKENS.textMuted} textTransform="uppercase" letterSpacing="0.03em" mb={1}>
        {label}
      </Text>
      <Text fontSize="20px" fontWeight={800} color={TOKENS.titleColor}>{value}</Text>
    </Box>
  );
}

export default function StudentDetailModal({ isOpen, onClose, studentId, onCourseUpdated }) {
  const [isLoading, setIsLoading] = useState(false);
  const [studentInfo, setStudentInfo] = useState(null);
  const [courses, setCourses] = useState([]);
  const [semesterFilter, setSemesterFilter] = useState(ALL);
  const [yearFilter, setYearFilter] = useState(ALL);
  const [academicYearFilter, setAcademicYearFilter] = useState(ALL);
  const [editingCourse, setEditingCourse] = useState(null);
  const toast = useToast();

  useEffect(() => {
    if (!isOpen || !studentId) return;
    setSemesterFilter(ALL);
    setYearFilter(ALL);
    setAcademicYearFilter(ALL);
    setIsLoading(true);
    annexureStudentCoursesService.getStudentCourses(studentId)
      .then((res) => {
        setStudentInfo({ student_id: res.student_id, student_name: res.student_name, batch: res.batch });
        setCourses(res.courses || []);
      })
      .catch((error) => {
        toast({
          title: 'Could not load student details',
          description: error.response?.data?.message || error.message,
          status: 'error', duration: 4000,
        });
        setCourses([]);
      })
      .finally(() => setIsLoading(false));
  }, [isOpen, studentId, toast]);

  const options = useMemo(() => ({
    semesters: [...new Set(courses.map(c => c.semester).filter(Boolean))].sort(),
    years: [...new Set(courses.map(c => c.year).filter(Boolean))].sort(),
    academicYears: [...new Set(courses.map(c => c.academic_year).filter(Boolean))].sort(),
  }), [courses]);

  const filteredCourses = useMemo(() => courses.filter(c => (
    (semesterFilter === ALL || c.semester === semesterFilter) &&
    (yearFilter === ALL || c.year === yearFilter) &&
    (academicYearFilter === ALL || c.academic_year === academicYearFilter)
  )), [courses, semesterFilter, yearFilter, academicYearFilter]);

  const totals = useMemo(() => {
    let totalCredits = 0, coreCredits = 0, coreCount = 0, electiveCount = 0;
    filteredCourses.forEach(c => {
      const credits = parseCredits(c.credits);
      totalCredits += credits;
      if (isCore(c.attribute)) {
        coreCredits += credits;
        coreCount += 1;
      } else {
        electiveCount += 1;
      }
    });
    return { totalCredits, coreCredits, coreCount, electiveCount };
  }, [filteredCourses]);

  const handleCourseSaved = (updated) => {
    setCourses(prev => prev.map(c => (c.id === updated.id ? { ...c, ...updated } : c)));
    onCourseUpdated?.();
  };

  const headerLabel = studentInfo
    ? `${studentInfo.student_name} · ${studentInfo.student_id}`
    : studentId;

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent maxH="88vh" maxW="1100px">
          <ModalHeader borderBottom="1px solid" borderColor={TOKENS.cardBorder}>
            <Text fontSize="18px" fontWeight={700} color={TOKENS.titleColor}>{headerLabel}</Text>
            {studentInfo?.batch && (
              <Text fontSize="13px" fontWeight={400} color={TOKENS.textMuted} mt={1}>
                Batch: {studentInfo.batch}
              </Text>
            )}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody py={4}>
            {isLoading ? (
              <Flex justify="center" align="center" py={16}>
                <Spinner color="blue.500" />
              </Flex>
            ) : (
              <>
                {/* Pivot-style local filters */}
                <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3} mb={4}>
                  <FormControl>
                    <FormLabel fontSize="12px" color={TOKENS.textMuted} mb={1}>Semester</FormLabel>
                    <Select size="sm" value={semesterFilter} onChange={e => setSemesterFilter(e.target.value)}>
                      <option value={ALL}>All semesters</option>
                      {options.semesters.map(s => <option key={s} value={s}>{s}</option>)}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="12px" color={TOKENS.textMuted} mb={1}>Academic Year</FormLabel>
                    <Select size="sm" value={academicYearFilter} onChange={e => setAcademicYearFilter(e.target.value)}>
                      <option value={ALL}>All academic years</option>
                      {options.academicYears.map(y => <option key={y} value={y}>{y}</option>)}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="12px" color={TOKENS.textMuted} mb={1}>Year</FormLabel>
                    <Select size="sm" value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
                      <option value={ALL}>All years</option>
                      {options.years.map(y => <option key={y} value={y}>{y}</option>)}
                    </Select>
                  </FormControl>
                </SimpleGrid>

                {/* Live totals */}
                <SimpleGrid columns={{ base: 2, sm: 4 }} spacing={3} mb={5}>
                  <MiniStat label="Total Credits" value={totals.totalCredits} accent={{ soft: '#EFF6FF', text: '#1D4ED8' }} />
                  <MiniStat label="Core Credits" value={totals.coreCredits} accent={{ soft: '#ECFDF5', text: '#047857' }} />
                  <MiniStat label="Core Courses" value={totals.coreCount} accent={{ soft: '#F5F3FF', text: '#6D28D9' }} />
                  <MiniStat label="Elective Courses" value={totals.electiveCount} accent={{ soft: '#FFFBEB', text: '#B45309' }} />
                </SimpleGrid>

                <Divider mb={3} />

                <Box overflowX="auto" border="1px solid" borderColor={TOKENS.cardBorder} borderRadius="8px">
                  <Table size="sm">
                    <Thead>
                      <Tr style={{ background: TOKENS.gradientBg }}>
                        <Th color="white">Course Code</Th>
                        <Th color="white">Course Title</Th>
                        <Th color="white">Attribute</Th>
                        <Th color="white" isNumeric>Credits</Th>
                        <Th color="white">Semester</Th>
                        <Th color="white">Academic Year</Th>
                        <Th color="white">Year</Th>
                        <Th color="white">Department</Th>
                        <Th color="white">Area</Th>
                        <Th color="white"></Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {filteredCourses.length === 0 ? (
                        <Tr>
                          <Td colSpan={10} textAlign="center" py={6}>
                            <Text color={TOKENS.textMuted}>No courses match these filters</Text>
                          </Td>
                        </Tr>
                      ) : (
                        filteredCourses.map(course => (
                          <Tr key={course.id} _hover={{ bg: TOKENS.hoverBg }}>
                            <Td fontFamily="mono" fontSize="13px">{course.course_code}</Td>
                            <Td fontSize="13px" maxW="320px">
                              <Tooltip label={course.course_title} hasArrow placement="top-start" openDelay={300}>
                                <Text noOfLines={1} cursor="default">{course.course_title}</Text>
                              </Tooltip>
                            </Td>
                            <Td>
                              <Badge colorScheme={isCore(course.attribute) ? 'green' : 'gray'} borderRadius="full">
                                {course.attribute || 'N/A'}
                              </Badge>
                            </Td>
                            <Td isNumeric fontSize="13px">{course.credits}</Td>
                            <Td fontSize="13px">{course.semester || 'N/A'}</Td>
                            <Td fontSize="13px">{course.academic_year || 'N/A'}</Td>
                            <Td fontSize="13px">{course.year || 'N/A'}</Td>
                            <Td fontSize="13px">{course.department}</Td>
                            <Td fontSize="13px">{course.area}</Td>
                            <Td>
                              <Tooltip label="Edit this course" hasArrow>
                                <IconButton
                                  icon={<PencilSquareIcon className="h-4 w-4" />}
                                  size="xs" variant="ghost" colorScheme="blue"
                                  aria-label="Edit course"
                                  onClick={() => setEditingCourse(course)}
                                />
                              </Tooltip>
                            </Td>
                          </Tr>
                        ))
                      )}
                    </Tbody>
                  </Table>
                </Box>

                <HStack mt={3} justify="flex-end">
                  <Text fontSize="12px" color={TOKENS.textFaint}>
                    Showing {filteredCourses.length} of {courses.length} total course rows for this student
                  </Text>
                </HStack>
              </>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>

      <CourseEditModal
        isOpen={!!editingCourse}
        onClose={() => setEditingCourse(null)}
        record={editingCourse}
        onSaved={handleCourseSaved}
      />
    </>
  );
}
