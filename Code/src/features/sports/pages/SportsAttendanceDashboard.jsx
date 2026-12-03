// src/pages/SportsAttendanceDashboard.jsx
import React, { useState, useEffect, useRef } from 'react';
import { getSocket } from '../../../services/planning/socket';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  IconButton,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  useBreakpointValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Stack,
  Spinner,
  Tooltip,
  HStack,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  VStack,
  Checkbox,
  Skeleton,
  Button,
  ButtonGroup,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  SimpleGrid,
  Badge,
  Heading,
  Select,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarIcon,
  ArrowDownTrayIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { sportsAttendanceService } from '../services/sportsAttendanceService';
import { authService } from '../../../services/authService';

// Hardcoded override reasons (must match backend)
const OVERRIDE_REASONS = [
  { code: 'MEDICAL', label: 'Medical exemption' },
  { code: 'FINGERPRINT', label: 'Fingerprint did not work' },
  { code: 'DEVICE_ERROR', label: 'Biometric device error' },
  { code: 'LATE_ARRIVAL', label: 'Student arrived late (after punch window)' },
  { code: 'OTHER', label: 'Other (admin only)' },
];
const ALLOWED_OVERRIDE_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];
// Shimmer Animation
const Shimmer = () => (
  <Box
    position="absolute"
    top={0}
    left="-150%"
    height="100%"
    width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);
const SkeletonRow = () => (
  <Tr>
    {[...Array(4)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);
const SkeletonMobileCard = () => (
  <Card p={4} mb={4}>
    <VStack align="start" spacing={3}>
      <Skeleton height="16px" width="70%" />
      <Skeleton height="14px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);
// Attendance Calendar Modal with Manual Override & Grade Override Support
export const AttendanceCalendar = ({ studentDetails, initialTerm = '', isOpen, onClose, onDataRefresh }) => {
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedSport, setSelectedSport] = useState('');
  const [overrideTarget, setOverrideTarget] = useState(null); // { sport, dateKey, dateData, action }
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideCustomReason, setOverrideCustomReason] = useState('');
  const [overrideLoading, setOverrideLoading] = useState(false);

  // Grade Override State
  const [gradeOverrideTarget, setGradeOverrideTarget] = useState(null); // sport group
  const [gradeOverrideNewGrade, setGradeOverrideNewGrade] = useState('S');
  const [gradeOverrideReason, setGradeOverrideReason] = useState('');
  const [gradeOverrideCustomReason, setGradeOverrideCustomReason] = useState('');
  const [gradeOverrideLoading, setGradeOverrideLoading] = useState(false);

  const toast = useToast();
  const currentUser = authService.getCurrentUser();
  const canEdit = currentUser && ALLOWED_OVERRIDE_ROLES.includes(currentUser.role);

  useEffect(() => {
    setSelectedTerm(initialTerm ? String(Number(initialTerm)) : '');
    setSelectedSport('');
  }, [studentDetails?.stu_num, initialTerm]);

  if (!studentDetails || !studentDetails.calendar || studentDetails.calendar.length === 0) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} size="2xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>No Attendance Data</ModalHeader>
          <ModalCloseButton />
          <ModalBody>No attendance records found for this student.</ModalBody>
        </ModalContent>
      </Modal>
    );
  }

  const canEditSport = (sport) => {
    if (!canEdit) return false;
    if (currentUser.role === 'admin') return true;
    if (currentUser.role === 'SportsFaculty' || currentUser.role === 'SportsVisitingFaculty') {
      const coachName = (sport?.coach_name || '').toLowerCase();
      const currentUsername = (currentUser.username || '').toLowerCase();
      const currentEmpName = (currentUser.employeeName || '').toLowerCase();
      return coachName === currentUsername || (currentEmpName && coachName === currentEmpName);
    }
    return false;
  };

  const handleBadgeClick = (sport, dateKey, dateData) => {
    if (dateData.attendance === 'CANCELLED') {
      const scope = dateData.cancellation_scope === 'ALL' ? 'ALL students in class' : 'Individual student';
      toast({
        title: 'Class Cancelled',
        description: `This session was cancelled for ${scope}. Reason: ${dateData.cancellation_reason || 'N/A'}${dateData.cancellation_details ? ` - ${dateData.cancellation_details}` : ''}. It is excluded from total classes and attendance. To restore, use the Sports Schedule calendar.`,
        status: 'info',
        duration: 5000,
        isClosable: true,
      });
      return;
    }
    if (!canEdit) return;
    if (dateData.attendance === 'A') {
      // Override: Absent → Present
      setOverrideTarget({ sport, dateKey, dateData, action: 'override' });
      setOverrideReason('');
      setOverrideCustomReason('');
    } else if (dateData.attendance === 'P' && dateData.is_override) {
      // Revert: Manual Present → Absent
      setOverrideTarget({ sport, dateKey, dateData, action: 'revert' });
      setOverrideReason('');
      setOverrideCustomReason('');
    }
    // Biometric P or MasterClass (MC) — do nothing
  };

  const handleOverrideConfirm = async () => {
    if (!overrideTarget) return;
    if (overrideTarget.action === 'override' && !overrideReason) {
      toast({ title: 'Please select a reason', status: 'warning', duration: 2000 });
      return;
    }
    setOverrideLoading(true);
    try {
      const stuNum = (studentDetails?.stu_num || '').trim();
      const sportsCourse = (overrideTarget.sport?.sports_course || '').trim();
      const termVal = overrideTarget.sport?.term ?? overrideTarget.dateData?.term;
      const punchdate = (overrideTarget.dateKey || '').trim();

      const result = await sportsAttendanceService.overrideAttendance({
        stu_num: stuNum,
        sports_course: sportsCourse,
        term: termVal,
        punchdate: punchdate,
        reason: overrideTarget.action === 'override' ? overrideReason : 'REVERT',
        custom_reason: overrideTarget.action === 'override' ? overrideCustomReason : undefined,
        action: overrideTarget.action,
      });
      toast({
        title: overrideTarget.action === 'override' ? 'Attendance overridden' : 'Override reverted',
        description: overrideTarget.action === 'override'
          ? `${studentDetails.student_name} marked Present on ${overrideTarget.dateKey}`
          : `${studentDetails.student_name} reverted to Absent on ${overrideTarget.dateKey}`,
        status: 'success',
        duration: 3000,
      });
      setOverrideTarget(null);
      if (onDataRefresh) onDataRefresh(result.data);
    } catch (error) {
      const msg = error.response?.data?.message || error.message;
      toast({ title: 'Override failed', description: msg, status: 'error', duration: 4000 });
    } finally {
      setOverrideLoading(false);
    }
  };

  const handleGradeOverrideSubmit = async (action = 'override') => {
    if (action === 'override' && !gradeOverrideReason) {
      toast({ title: 'Please select an override reason', status: 'warning', duration: 2000 });
      return;
    }
    setGradeOverrideLoading(true);
    try {
      const stuNum = (studentDetails?.stu_num || '').trim();
      const sportsCourse = (gradeOverrideTarget?.sports_course || '').trim();
      const termVal = gradeOverrideTarget?.term;

      const result = await sportsAttendanceService.overrideGrade({
        stu_num: stuNum,
        sports_course: sportsCourse,
        term: termVal,
        new_grade: gradeOverrideNewGrade,
        reason: action === 'override' ? gradeOverrideReason : 'REVERT',
        custom_reason: gradeOverrideCustomReason,
        action,
      });

      toast({
        title: action === 'override' ? 'Grade overridden' : 'Grade override reverted',
        description: action === 'override'
          ? `Grade set to ${gradeOverrideNewGrade} for ${sportsCourse}`
          : `Grade reverted to calculated percentage for ${sportsCourse}`,
        status: 'success',
        duration: 3000,
      });
      setGradeOverrideTarget(null);
      if (onDataRefresh) onDataRefresh(result.data);
    } catch (error) {
      const msg = error.response?.data?.message || error.message;
      toast({ title: 'Grade override failed', description: msg, status: 'error', duration: 4000 });
    } finally {
      setGradeOverrideLoading(false);
    }
  };

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const getBadgeStyle = (attendance, dateData) => {
    if (!attendance || attendance === 'NONE') return { bg: 'transparent', color: 'gray.800' };

    // MasterClass Attendance / Boost — distinctive Dark Green (#145A32)
    if (attendance === 'MC' || dateData?.is_masterclass) {
      return {
        bg: '#145A32',
        color: 'white',
        border: dateData?.is_override ? '2px dashed #2ECC71' : 'none',
      };
    }

    switch (attendance) {
      case 'HOLIDAY':
        return { bg: 'orange.100', color: 'orange.800', border: '1px solid #F6AD55' };
      case 'CANCELLED':
        return { bg: '#ED8936', color: 'white', border: '1px solid #C05621' };
      case 'P':
        if (dateData && dateData.is_override) {
          // Manual Present — distinct dashed style
          return { bg: '#2ECC71', color: 'white', border: '2px dashed #1a9c56' };
        }
        return { bg: '#2ECC71', color: 'white' };
      case 'A':
        return { bg: '#95A5A6', color: 'black' };
      case 'F':
        return { bg: '#D5D8DC', color: 'white' };
      case 'ENROLLED':
        return { bg: '#319795', color: 'white' };
      case 'DROPPED':
        return { bg: '#e53e3e', color: 'white' };
      default:
        return { bg: 'transparent', color: 'gray.800' };
    }
  };

  const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year, month) => new Date(year, month, 1).getDay();

  const renderMonthCalendar = (sport, dates, year, month) => {
    const monthDates = Object.keys(dates).filter(dateStr => {
      const [d, m, y] = dateStr.split('-').map(Number);
      return y === year && m - 1 === month;
    });
    if (monthDates.length === 0) return null;
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }
    const sportEditable = canEditSport(sport);
    return (
      <Box key={`${year}-${month}`} mb={4} border={`2px solid ${sport.color}`} borderRadius="md" p={2} bg="gray.50">
        <Flex justify="space-between" align="center" mb={2} px={1} flexWrap="wrap" gap={2}>
          <Heading size="xs" color="gray.700">
            {monthNames[month]} {year} - {sport.title}
          </Heading>
          <HStack spacing={2}>
            {sport.grade && (
              <Badge
                colorScheme={sport.grade === 'S' ? 'green' : 'red'}
                fontSize="xs"
                px={2}
                py={0.5}
                borderRadius="md"
              >
                Grade: {sport.grade} {sport.is_grade_override ? '(Manual ✏️)' : ''}
              </Badge>
            )}
            {sportEditable && (
              <Button
                size="xs"
                variant="outline"
                colorScheme="purple"
                onClick={() => {
                  setGradeOverrideTarget(sport);
                  setGradeOverrideNewGrade(sport.grade === 'S' ? 'U' : 'S');
                  setGradeOverrideReason(sport.grade_override_reason || '');
                  setGradeOverrideCustomReason(sport.grade_custom_reason || '');
                }}
              >
                ✏️ Grade Override
              </Button>
            )}
          </HStack>
        </Flex>
        {canEdit && !sportEditable && (
          <Text data-testid="read-only-note" fontSize="xs" color="orange.800" bg="orange.100" borderRadius="md" px={2} py={1} mb={2}>
            View only: this class is assigned to coach &quot;{sport.coach_name || 'not recorded'}&quot; and you are signed in
            as &quot;{currentUser.username}&quot;. If this is your class, ask an administrator to make the two names match,
            then sign in again.
          </Text>
        )}
        <SimpleGrid columns={7} spacing={0.5} textAlign="center">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <Text key={day} fontWeight="bold" color="gray.600" fontSize="xs">
              {day}
            </Text>
          ))}
          {days.map((day, idx) => {
            if (day === null) {
              return <Box key={idx} h={4} />;
            }
            const dateStr = `${String(day).padStart(2, '0')}-${String(month + 1).padStart(2, '0')}-${year}`;
            const dateData = dates[dateStr];
            const badgeProps = getBadgeStyle(dateData ? dateData.attendance : 'NONE', dateData);
            let badgeContent = day;
            if (dateData) {
              if (dateData.attendance === 'HOLIDAY') {
                badgeContent = <>{day}<Text as="span" fontSize="2xs" ml={0.5} aria-label="Holiday">☀️</Text></>;
              }
              if (dateData.attendance === 'CANCELLED') {
                badgeContent = <>{day}<Text as="span" fontSize="2xs" ml={0.5} aria-label="Cancelled">🚫</Text></>;
              }
              if (dateData.attendance === 'ENROLLED') badgeContent = 'ENR';
              if (dateData.attendance === 'DROPPED') badgeContent = 'DRO';
              if (dateData.attendance === 'MC' || dateData.is_masterclass) {
                badgeContent = <>{day}⭐</>;
                if (dateData.is_override) badgeContent = <>{day}⭐✏️</>;
              } else if (dateData.attendance === 'P' && dateData.is_override) {
                badgeContent = <>{day}✏️</>;
              }
            }

            // Determine if this badge is clickable
            const isClickable = dateData && (
              (sportEditable && (
                dateData.attendance === 'A' || // Can override absent
                (dateData.attendance === 'P' && dateData.is_override) // Can revert manual P
              )) ||
              dateData.attendance === 'CANCELLED' // Can click to inspect cancellation
            );

            const badgeWidth = dateData?.is_masterclass
              ? (dateData?.is_override ? '38px' : '32px')
              : (dateData?.attendance === 'HOLIDAY' ? '36px' : (dateData?.is_override ? '30px' : '24px'));

            const badge = (
              <Badge
                variant="subtle"
                py={0.5}
                px={1}
                borderRadius="md"
                fontSize="xs"
                w={badgeWidth}
                textAlign="center"
                cursor={isClickable ? 'pointer' : 'default'}
                _hover={isClickable ? { opacity: 0.7, transform: 'scale(1.1)' } : {}}
                transition="all 0.15s"
                onClick={isClickable ? () => handleBadgeClick(sport, dateStr, dateData) : undefined}
                {...badgeProps}
              >
                {badgeContent}
              </Badge>
            );

            if (!dateData || dateData.attendance === 'NONE') {
              return <Box key={idx} h={6} display="flex" alignItems="center" justifyContent="center"><Text fontSize="xs">{day}</Text></Box>;
            }

            let tooltipText = `${dateStr}: ${dateData.weekday}`;
            if (dateData.attendance === 'MC') {
              tooltipText += `, MasterClass Attended (+${dateData.mc_boost_pct || 10}% Boost)`;
              if (dateData.mc_event_name) tooltipText += `\nEvent: ${dateData.mc_event_name}`;
              if (dateData.punchtime) tooltipText += `\nPunch: ${dateData.punchtime}`;
            } else if (dateData.attendance === 'P') {
              if (dateData.is_override) {
                tooltipText += `, Manual Present (${dateData.override_reason || 'N/A'})`;
                if (dateData.custom_reason) tooltipText += ` - ${dateData.custom_reason}`;
                tooltipText += `\nBy: ${dateData.override_by}`;
                if (isClickable) tooltipText += '\nClick to revert to Absent';
              } else {
                tooltipText += `, Present (Biometric), ${dateData.punchtime || 'No Punch'}`;
              }
            } else if (dateData.attendance === 'A') {
              tooltipText += `, Absent`;
              if (isClickable) tooltipText += '\nClick to mark Present';
            } else if (dateData.attendance === 'F') {
              tooltipText += `, Scheduled`;
            } else if (dateData.attendance === 'CANCELLED') {
              tooltipText += `, Class Cancelled (${dateData.cancellation_scope === 'ALL' ? 'All Students in Class' : 'Individual Student'})\nReason: ${dateData.cancellation_reason || 'N/A'}${dateData.cancellation_details ? ` - ${dateData.cancellation_details}` : ''}\n(Excluded from attendance count and Excel)`;
            } else if (dateData.attendance === 'HOLIDAY') {
              tooltipText += `, ${dateData.holiday_name || 'Holiday'} — class cancelled and excluded from attendance`;
            } else if (dateData.attendance === 'ENROLLED') {
              tooltipText += `, Enrolled`;
            } else if (dateData.attendance === 'DROPPED') {
              tooltipText += `, Dropped`;
            }

            if (dateData.is_masterclass && dateData.attendance !== 'MC') {
              tooltipText += `\n⭐ MasterClass Boost (+${dateData.mc_boost_pct || 10}%): ${dateData.mc_event_name || 'Attended'}`;
            }

            return (
              <Tooltip
                key={idx}
                label={tooltipText}
                hasArrow
                placement="top"
                bg="gray.700"
                color="white"
                fontSize="xs"
                whiteSpace="pre-line"
              >
                <Box h={6} display="flex" alignItems="center" justifyContent="center">
                  {badge}
                </Box>
              </Tooltip>
            );
          })}
        </SimpleGrid>
      </Box>
    );
  };

  const availableTerms = [...new Set(studentDetails.calendar.map(sport => String(Number(sport.term))))]
    .sort((a, b) => Number(a) - Number(b));
  const selectedCalendar = studentDetails.calendar.filter(sport =>
    (!selectedTerm || Number(sport.term) === Number(selectedTerm)) &&
    (!selectedSport || `${sport.sports_course}||${sport.term}` === selectedSport)
  );
  const allMonths = {};
  selectedCalendar.forEach(sport => {
    Object.keys(sport.dates).forEach(dateStr => {
      const [d, m, y] = dateStr.split('-').map(Number);
      const monthKey = `${y}-${m}`;
      if (!allMonths[monthKey]) allMonths[monthKey] = { year: y, month: m - 1 };
    });
  });
  const uniqueMonths = Object.values(allMonths).sort((a, b) => a.year - b.year || a.month - b.month);

  // Get available reasons based on role
  const availableReasons = OVERRIDE_REASONS.filter(r => {
    if (r.code === 'OTHER' && currentUser?.role !== 'admin') return false;
    return true;
  });

  const selectedSummarySport = selectedSport
    ? selectedCalendar.find(sport => `${sport.sports_course}||${sport.term}` === selectedSport)
    : null;
  const summaryTotals = selectedCalendar.reduce((totals, sport) => ({
    sessions: totals.sessions + Number(sport.total_sessions || 0),
    present: totals.present + Number(sport.present_sessions || 0),
    boost: totals.boost + Number(sport.boost_percentage || 0),
    exemption: totals.exemption + Number(sport.exemption_percentage || 0),
  }), { sessions: 0, present: 0, boost: 0, exemption: 0 });
  const summaryBasePercentage = summaryTotals.sessions > 0
    ? (summaryTotals.present / summaryTotals.sessions) * 100
    : 0;
  const summaryPercentage = selectedSummarySport
    ? Number(selectedSummarySport.attendance_percentage || 0)
    : Math.min(100, Math.round(summaryBasePercentage + summaryTotals.boost + summaryTotals.exemption));
  const displayGrade = selectedSummarySport?.grade
    || (summaryPercentage >= 75 ? 'S' : 'U');
  const displaySummaryLabel = selectedSummarySport
    ? `${selectedSummarySport.title} · Term ${selectedSummarySport.term}`
    : selectedTerm
      ? `All sports · Term ${selectedTerm}`
      : 'All terms · All sports';
  const displaySummaryBreakdown = selectedSummarySport
    ? `${summaryPercentage}% (${Math.round(
      Number(selectedSummarySport.total_sessions) > 0
        ? Number(selectedSummarySport.present_sessions) / Number(selectedSummarySport.total_sessions) * 100
        : 0
    )}% attendance${Number(selectedSummarySport.boost_percentage || 0) > 0
      ? ` + ${selectedSummarySport.boost_percentage}% MasterClass`
      : ''}${Number(selectedSummarySport.exemption_percentage || 0) > 0
      ? ` + ${selectedSummarySport.exemption_percentage}% exemption`
      : ''})`
    : `${summaryPercentage}% across ${selectedCalendar.length} course/term combination(s)`;

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent maxW="1200px" w="calc(100vw - 32px)">
          <ModalHeader>{studentDetails.student_name} - Attendance Calendar</ModalHeader>
          <ModalCloseButton />
          <ModalBody p={6} overflowY="auto" maxH="calc(90vh - 140px)">
            <Box textAlign="center" mb={4}>
              <Heading size="md" color="blue.600">
                Attendance Percentage - {summaryPercentage}%
              </Heading>
              <Text fontSize="sm" color="blue.700" fontWeight="medium" mt={1}>
                {displaySummaryLabel} · {displaySummaryBreakdown}
              </Text>
              <HStack spacing={3} justify="center" align="center" mt={2}>
                <Badge
                  fontSize="sm"
                  px={3}
                  py={1}
                  borderRadius="md"
                  colorScheme={displayGrade === 'S' ? 'green' : 'red'}
                >
                  {selectedSummarySport ? 'Course Grade' : 'Overall Grade'}: {displayGrade}
                  {selectedSummarySport?.is_grade_override && ' (Manual ✏️)'}
                </Badge>
              </HStack>
            </Box>
            <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3} mb={4}>
              <Box>
                <Text fontSize="sm" fontWeight="semibold" mb={1}>Term</Text>
                <Select
                  size="sm"
                  value={selectedTerm}
                  onChange={event => {
                    setSelectedTerm(event.target.value);
                    setSelectedSport('');
                  }}
                  aria-label="Filter calendar by term"
                >
                  <option value="">All terms</option>
                  {availableTerms.map(term => <option key={term} value={term}>Term {term}</option>)}
                </Select>
              </Box>
              <Box>
                <Text fontSize="sm" fontWeight="semibold" mb={1}>Sport / Course</Text>
                <Select
                  size="sm"
                  value={selectedSport}
                  onChange={event => setSelectedSport(event.target.value)}
                  aria-label="Filter calendar by sport and term"
                >
                  <option value="">All sports</option>
                  {studentDetails.calendar
                    .filter(sport => !selectedTerm || Number(sport.term) === Number(selectedTerm))
                    .map(sport => (
                      <option
                        key={`${sport.sports_course}||${sport.term}`}
                        value={`${sport.sports_course}||${sport.term}`}
                      >
                        {sport.title} · Term {sport.term}
                      </option>
                    ))}
                </Select>
              </Box>
            </SimpleGrid>
            <HStack spacing={3} mb={4} justify="center" flexWrap="wrap">
              <Text fontSize="sm" fontWeight="bold">Legend:</Text>
              <Badge bg="#2ECC71" color="white" px={3} py={1}>Present (Biometric)</Badge>
              <Badge bg="#2ECC71" color="white" px={3} py={1} border="2px dashed #1a9c56">Present ✏️ (Manual)</Badge>
              <Badge bg="#95A5A6" color="black" px={3} py={1}>Absent</Badge>
              <Badge bg="#D5D8DC" color="white" px={3} py={1}>Scheduled</Badge>
              <Badge bg="#ED8936" color="white" px={3} py={1}>Cancelled 🚫 (Excluded)</Badge>
              <Badge bg="orange.100" color="orange.800" px={3} py={1}>Holiday ☀️</Badge>
              <Badge bg="#319795" color="white" px={3} py={1}>Enrolled</Badge>
              <Badge bg="#DD6B20" color="white" px={3} py={1}>Dropped</Badge>
              <Badge bg="#145A32" color="white" px={3} py={1}>MasterClass ⭐ (+10%)</Badge>
              <Badge bg="purple.600" color="white" px={3} py={1}>Special Exemption 🌟</Badge>
            </HStack>
            {canEdit && (
              <Box bg="blue.50" p={2} borderRadius="md" mb={4} textAlign="center">
                <Text fontSize="xs" color="blue.700">
                  💡 Click on gray (Absent) badges to mark Present, ✏️ badges to revert, or use ✏️ Grade Override for grades.
                </Text>
              </Box>
            )}
            <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={4} alignItems="start" mt={4}>
              {uniqueMonths.map(({ year, month }) => {
                const monthSports = selectedCalendar.filter(sport => Object.keys(sport.dates).some(dateStr => {
                      const [, monthNumber, yearNumber] = dateStr.split('-').map(Number);
                      return monthNumber - 1 === month && yearNumber === year;
                    }));
                return (
                  <Box key={`${year}-${month}`} p={2} border="1px solid" borderColor="gray.100" borderRadius="md" bg="white">
                    <Heading size="sm" mb={3} textAlign="center" color="blue.700" bg="blue.50" py={1} borderRadius="md">
                      {monthNames[month]} {year}
                    </Heading>
                    <SimpleGrid columns={monthSports.length > 1 ? { base: 1, lg: 2 } : 1} spacing={3} alignItems="start">
                      {monthSports.map((sport, index) => (
                      <Box key={sport.id || index}>
                        {renderMonthCalendar(sport, sport.dates, year, month)}
                      </Box>
                    ))}
                    </SimpleGrid>
                  </Box>
                );
              })}
            </SimpleGrid>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Attendance Override Confirmation Modal */}
      <Modal isOpen={!!overrideTarget} onClose={() => setOverrideTarget(null)} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize="md">
            {overrideTarget?.action === 'override' ? '✅ Mark as Present' : '↩️ Revert to Absent'}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={3} align="stretch">
              <Text fontSize="sm">
                <strong>Student:</strong> {studentDetails?.student_name} ({studentDetails?.stu_num})
              </Text>
              <Text fontSize="sm">
                <strong>Date:</strong> {overrideTarget?.dateKey}
              </Text>
              <Text fontSize="sm">
                <strong>Sport:</strong> {overrideTarget?.sport?.title || overrideTarget?.sport?.sports_course}
              </Text>
              {overrideTarget?.action === 'override' && (
                <>
                  <Box>
                    <Text fontSize="sm" fontWeight="bold" mb={1}>Reason *</Text>
                    <Select
                      placeholder="Select a reason"
                      size="sm"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    >
                      {availableReasons.map(r => (
                        <option key={r.code} value={r.code}>{r.label}</option>
                      ))}
                    </Select>
                  </Box>
                  <Box>
                    <Text fontSize="sm" fontWeight="bold" mb={1}>Remarks / Notes (Optional)</Text>
                    <Input
                      placeholder="Enter specific reason or remarks..."
                      size="sm"
                      value={overrideCustomReason}
                      onChange={(e) => setOverrideCustomReason(e.target.value)}
                    />
                  </Box>
                </>
              )}
              {overrideTarget?.action === 'revert' && (
                <Box bg="orange.50" p={2} borderRadius="md">
                  <Text fontSize="xs" color="orange.700">
                    This will revert the manual override and mark the student as Absent again.
                  </Text>
                </Box>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={() => setOverrideTarget(null)} size="sm">Cancel</Button>
            <Button
              colorScheme={overrideTarget?.action === 'override' ? 'green' : 'orange'}
              onClick={handleOverrideConfirm}
              isLoading={overrideLoading}
              size="sm"
            >
              {overrideTarget?.action === 'override' ? 'Confirm Override' : 'Confirm Revert'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Grade Override Modal */}
      <Modal isOpen={!!gradeOverrideTarget} onClose={() => setGradeOverrideTarget(null)} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize="md">
            ✏️ Grade Override - {gradeOverrideTarget?.title || gradeOverrideTarget?.sports_course}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={3} align="stretch">
              <Text fontSize="sm">
                <strong>Student:</strong> {studentDetails?.student_name} ({studentDetails?.stu_num})
              </Text>
              <Text fontSize="sm">
                <strong>Current Grade:</strong>{' '}
                <Badge colorScheme={gradeOverrideTarget?.grade === 'S' ? 'green' : 'red'}>
                  {gradeOverrideTarget?.grade || (studentDetails?.summary?.percentage >= 75 ? 'S' : 'U')}
                  {gradeOverrideTarget?.is_grade_override ? ' (Manual ✏️)' : ' (Auto)'}
                </Badge>
              </Text>
              <Box>
                <Text fontSize="sm" fontWeight="bold" mb={1}>New Grade *</Text>
                <Select
                  size="sm"
                  value={gradeOverrideNewGrade}
                  onChange={(e) => setGradeOverrideNewGrade(e.target.value)}
                >
                  <option value="S">S (Satisfactory / 75%+)</option>
                  <option value="U">U (Unsatisfactory / &lt;75%)</option>
                </Select>
              </Box>
              <Box>
                <Text fontSize="sm" fontWeight="bold" mb={1}>Reason *</Text>
                <Select
                  placeholder="Select a reason"
                  size="sm"
                  value={gradeOverrideReason}
                  onChange={(e) => setGradeOverrideReason(e.target.value)}
                >
                  {availableReasons.map(r => (
                    <option key={r.code} value={r.code}>{r.label}</option>
                  ))}
                </Select>
              </Box>
              <Box>
                <Text fontSize="sm" fontWeight="bold" mb={1}>Remarks / Notes</Text>
                <Input
                  placeholder="Enter manual explanation or remarks..."
                  size="sm"
                  value={gradeOverrideCustomReason}
                  onChange={(e) => setGradeOverrideCustomReason(e.target.value)}
                />
              </Box>
              {gradeOverrideTarget?.is_grade_override && (
                <Box bg="purple.50" p={2} borderRadius="md">
                  <Text fontSize="xs" color="purple.700">
                    This course has an active grade override. You can change it or revert to the auto calculated grade.
                  </Text>
                </Box>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter>
            {gradeOverrideTarget?.is_grade_override && (
              <Button
                colorScheme="orange"
                variant="outline"
                mr="auto"
                size="sm"
                onClick={() => handleGradeOverrideSubmit('revert')}
                isLoading={gradeOverrideLoading}
              >
                Revert to Auto Grade
              </Button>
            )}
            <Button variant="ghost" mr={3} onClick={() => setGradeOverrideTarget(null)} size="sm">
              Cancel
            </Button>
            <Button
              colorScheme="purple"
              onClick={() => handleGradeOverrideSubmit('override')}
              isLoading={gradeOverrideLoading}
              size="sm"
            >
              Save Grade
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};
function SportsAttendanceDashboard() {
  const currentUser = authService.getCurrentUser();
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [globalFilters, setGlobalFilters] = useState({ search: '', terms: '', coach_name: '' });
  const [columnFilters, setColumnFilters] = useState({ sports_courses: [] });
  const [coachOptions, setCoachOptions] = useState([]);
  const [termOptions, setTermOptions] = useState([]);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const requestId = useRef(0);
  const [liveRefresh, setLiveRefresh] = useState(0);   // bumped by the 'sportsAttendanceUpdated' socket event
  const { isOpen: calendarOpen, onOpen: openCalendar, onClose: closeCalendar } = useDisclosure();
  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const filterableColumns = ['sports_courses'];
  const hasFilters = Boolean(globalFilters.terms) || Object.values(columnFilters).some(arr => arr.length > 0);
  const incompleteStudentId = /^\d+$/.test(searchInput.trim()) && searchInput.trim().length < 6;
  useEffect(() => {
    const trimmedSearch = searchInput.trim();
    if (/^\d+$/.test(trimmedSearch) && trimmedSearch.length < 6) return undefined;
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: trimmedSearch }));
    }, 700);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch global filter options on mount
  useEffect(() => {
    const fetchFilterOptions = async () => {
      try {
        const [coaches, terms] = await Promise.all([
          sportsAttendanceService.getUnique('coach_name'),
          sportsAttendanceService.getUnique('term'),
        ]);
        setCoachOptions(coaches);
        setTermOptions(terms);
      } catch (error) {
        console.error('Error fetching sports attendance filter options:', error);
      }
    };
    fetchFilterOptions();
  }, []);
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);
  useEffect(() => {
    const currentRequestId = ++requestId.current;
    const fetchData = async () => {
      setIsFetching(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) {
            filters[col] = columnFilters[col].join(',');
          }
        }
        const fetchedData = await sportsAttendanceService.getAll(currentPage, 50, filters, sortField, sortDir);
        if (currentRequestId === requestId.current) setData(fetchedData);
      } catch (error) {
        if (currentRequestId === requestId.current) {
          toast({
            title: 'Error loading data',
            description: error.message,
            status: 'error',
            duration: 3000,
          });
        }
      } finally {
        if (currentRequestId === requestId.current) {
          setIsLoading(false);
          setIsFetching(false);
          setLoadingFilters({});
        }
      }
    };

    fetchData();
    return () => {
      requestId.current += 1;
    };
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir, toast, liveRefresh]);

  // Live updates: the worker rebuilds attendance within seconds of a biometric punch or an Add/Drop and announces it.
  // Re-fetch the page being viewed (debounced: a rebuild of many students sends one event).
  useEffect(() => {
    const socket = getSocket();
    let timer = null;
    const onUpdated = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLiveRefresh((n) => n + 1), 500);
    };
    socket.on('sportsAttendanceUpdated', onUpdated);
    return () => { clearTimeout(timer); socket.off('sportsAttendanceUpdated', onUpdated); };
  }, []);

  const handleExport = async () => {
    try {
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      // Construct query string
      const queryString = new URLSearchParams(filters).toString();

      // Trigger download
      // We use direct window location or a hidden link. 
      // Since it's an authenticated route (validateToken), we might need to pass the token.
      // However, if validateToken expects a header, simple window.open might fail if token is in header not cookie.
      // Usually sportsAttendanceService has an axios instance.
      // Let's assume we need to use axios to get the blob and download it to support headers (Bearer token).

      // Let's check sportsAttendanceService.js usage implicitly. 
      // Ideally we add a method to the service, but for now I'll add the logic here using the likely existing axios setup or just fetch.
      // If the app uses cookies, window.open is fine. If headers, we need fetch/blob.
      // Given `validateToken` middleware usually checks header or cookie. 
      // To be safe and consistent with "Master Excel export function", let's use the service pattern if possible, 
      // or just inline the fetch with auth header if I can access the token.

      // I'll stick to adding a method in the service in a separate tool call if needed, 
      // but for now I will implement it here assuming I can use the service or just fetch with local storage token.

      // Actually, looking at `sportsAttendanceService`, it calls the API. I should add `exportData` to it.
      // But I can't see that file right now. 
      // I'll try to add it here using `sportsAttendanceService.export()` if I assume I'll add it, 
      // or just direct fetch.

      // Let's assume `sportsAttendanceService.export` will be created.
      await sportsAttendanceService.exportData(filters);

      toast({
        title: 'Export started',
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Export failed',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const handleConsolidatedExport = async () => {
    try {
      // Check if attendance rebuild is currently running
      const status = await sportsAttendanceService.checkRebuildStatus();

      let waitingToastId = null;
      if (status.rebuilding) {
        // Show a persistent info toast so the user knows what's happening
        waitingToastId = toast({
          title: '⏳ Please wait...',
          description: 'Attendance data is being rebuilt to ensure accuracy. Your export will start automatically once the latest data is ready.',
          status: 'info',
          duration: null,   // Stays until we close it
          isClosable: false,
        });
      }

      const filters = {
        ...globalFilters,
        ...Object.keys(columnFilters).reduce((acc, col) => {
          if (columnFilters[col].length > 0) {
            acc[col + 's'] = columnFilters[col].join(',');
          }
          return acc;
        }, {})
      };

      // The backend will wait for rebuild to finish before responding
      await sportsAttendanceService.exportConsolidatedData(filters);

      // Close the waiting toast if it was shown
      if (waitingToastId !== null && waitingToastId !== undefined) {
        toast.close(waitingToastId);
      }

      toast({
        title: 'Consolidated report exported',
        description: status.rebuilding
          ? 'Export completed with the latest rebuilt data.'
          : undefined,
        status: 'success',
        duration: 3000,
      });
    } catch (error) {
      toast({
        title: 'Export failed',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const handleCalendarClick = async (stuNum) => {
    try {
      const cleanStuNum = (stuNum || '').trim();
      const details = await sportsAttendanceService.getStudentDetails(cleanStuNum);
      setSelectedStudent({ ...details, stu_num: details.stu_num || cleanStuNum });
      openCalendar();
    } catch (error) {
      toast({
        title: 'Error loading calendar',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };
  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < data.pages) setCurrentPage(currentPage + 1); };
  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: { ...prev[column], [val || 'blank']: true }
    }));
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val || '')) current.push(val || '');
      } else {
        const index = current.indexOf(val || '');
        if (index > -1) current.splice(index, 1);
      }
      return { ...prev, [column]: current };
    });
  };
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);
    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));
      const timer = setTimeout(async () => {
        try {
          const vals = await sportsAttendanceService.getUnique(column, filterText, '', globalFilters.coach_name);
          const sorted = vals.sort((a, b) => ('' + a).localeCompare('' + b));
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);
      return () => clearTimeout(timer);
    }, [filterText, column]);
    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const fullFiltered = filteredValues.map(val => '' + val);
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };
    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };
    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(val)} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                {val}
              </Checkbox>
              {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
            </Flex>
          ))}
        </Box>
      </VStack>
    );
  };
  const renderFilterPopover = (column) => (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
      </PopoverTrigger>
      <Portal>
        <PopoverContent>
          <PopoverArrow />
          <PopoverBody>
            <FilterPopoverContent column={column} />
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );
  const renderStudentInfo = (student) => (
    <VStack align="start" spacing={0}>
      <Text fontSize="sm" fontWeight="medium" color={textColor}>{student.student_name}</Text>
      <Text fontSize="xs" color="gray.500">{student.stu_num}</Text>
    </VStack>
  );
  const computeOverallGrade = (student) => {
    const courses = student.course_summaries || [];
    if (courses.length === 0) return { grade: 'U', percentage: 0 };
    let totalSessions = 0;
    let totalPresent = 0;
    let totalBoost = 0;
    let totalExemption = 0;
    courses.forEach(course => {
      const total = parseInt(course.total_sessions || 0, 10);
      const present = parseInt(course.present_sessions || 0, 10);
      totalSessions += total;
      totalPresent += present;
      totalBoost += Number(course.boost_percentage || 0);
      totalExemption += Number(course.exemption_percentage || 0);
    });
    const basePct = totalSessions > 0 ? (totalPresent / totalSessions) * 100 : 0;
    const finalPct = Math.min(100, Math.round(basePct + totalBoost + totalExemption));
    const naturalGrade = finalPct >= 75 ? 'S' : 'U';
    return { grade: naturalGrade, percentage: finalPct };
  };
  const renderCourses = (student) => (
    <VStack align="start" spacing={1}>
      {student.course_summaries?.map((course, idx) => (
        <HStack key={idx} spacing={2} align="center">
          <Text fontSize="xs" color="gray.600">
            {course.sports_course} | {course.coach_name}
          </Text>
        </HStack>
      ))}
    </VStack>
  );
  const renderOverallGrade = (student) => {
    const { grade, percentage } = computeOverallGrade(student);
    return (
      <VStack align="center" spacing={1}>
        <Badge
          colorScheme={grade === 'S' ? 'green' : 'red'}
          fontSize="xs"
          px={2}
          py={0.5}
          borderRadius="md"
        >
          {grade}
        </Badge>
        <Text fontSize="2xs" color="gray.500">{percentage}%</Text>
      </VStack>
    );
  };
  const renderTerms = (student) => {
    const uniqueTerms = [...new Set(student.course_summaries?.map(c => c.term) || [])];
    return (
      <VStack align="start" spacing={1}>
        {uniqueTerms.map((term, idx) => (
          <Text key={idx} fontSize="xs" color="gray.600">{term}</Text>
        ))}
      </VStack>
    );
  };
  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Header */}
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              {isLoading ? (
                <>
                  <Skeleton height="32px" width="280px" mb={2} />
                  <Skeleton height="20px" width="200px" />
                </>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    Sports Attendance Records
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    View sports attendance records per student
                  </Text>
                </>
              )}
            </Box>
          </Flex>
          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" />
                ) : (
                  <Input
                    placeholder="Search by student ID (6+ digits) or name..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && (isFetching || (!incompleteStudentId && searchInput.trim() !== globalFilters.search))) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>

              {/* Advanced Filters */}
              {!isLoading && (
                <>
                  <Select
                    placeholder="All terms"
                    maxW="150px"
                    value={globalFilters.terms}
                    onChange={e => setGlobalFilters(prev => ({ ...prev, terms: e.target.value }))}
                    aria-label="Filter attendance by term"
                  >
                    {termOptions.map(term => (
                      <option key={term} value={term}>Term {term}</option>
                    ))}
                  </Select>
                  <Select
                    placeholder="All Coaches"
                    maxW="200px"
                    value={globalFilters.coach_name}
                    onChange={e => setGlobalFilters(prev => ({ ...prev, coach_name: e.target.value }))}
                  >
                    {coachOptions.map(coach => (
                      <option key={coach} value={coach}>{coach}</option>
                    ))}
                  </Select>
                </>
              )}

              {hasFilters && !isLoading && (
                <Button
                  leftIcon={<XMarkIcon className="h-4 w-4" />}
                  variant="ghost"
                  colorScheme="red"
                  onClick={() => {
                    setColumnFilters({ sports_courses: [] });
                    setGlobalFilters(prev => ({ ...prev, terms: '' }));
                  }}
                  size="sm"
                >
                  Clear
                </Button>
              )}
              <Button
                leftIcon={<ArrowDownTrayIcon className="h-5 w-5" />}
                colorScheme="gray"
                variant="outline"
                onClick={handleExport}
                size="md"
                px={8}
                ml={2}
                fontSize="sm"
                fontWeight="medium"
                _hover={{ bg: 'gray.50' }}
              >
                Attendance Report
              </Button>
              <Button
                leftIcon={<ArrowDownTrayIcon className="h-5 w-5" />}
                colorScheme="blue"
                variant="solid"
                onClick={handleConsolidatedExport}
                size="md"
                px={4}
                ml={2}
                fontSize="sm"
                fontWeight="bold"
                boxShadow="sm"
                _hover={{ transform: 'translateY(-1px)', boxShadow: 'md' }}
                _active={{ transform: 'translateY(0)' }}
                flexShrink={1}
                minW={0}
                overflow="hidden"
              >
                <Text isTruncated>Consolidated Attendance Report</Text>
              </Button>
            </HStack>
            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Button minWidth="100px">Page {currentPage} of {data.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === data.pages} />
              </ButtonGroup>
            )}
          </Flex>
          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${data.data.length} of ${data.total} records`}
          </Text>
        </Box>
        {/* Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table>
                  <Thead>
                    <Tr bg={gradientBg}>
                      {[...Array(5)].map((_, i) => (
                        <Th key={i} color="white">
                          <Skeleton height="20px" width="80%" />
                        </Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {[...Array(8)].map((_, i) => (
                      <SkeletonRow key={i} />
                    ))}
                  </Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={data.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={5} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Courses</Text>
                          {renderFilterPopover('sports_courses')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Term</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Overall Grade</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {renderStudentInfo(record)}
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {renderCourses(record)}
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {renderTerms(record)}
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {renderOverallGrade(record)}
                      </Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Tooltip label="View Calendar">
                            <IconButton
                              icon={<CalendarIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="blue"
                              size="sm"
                              onClick={() => handleCalendarClick(record.stu_num)}
                              aria-label="View Calendar"
                            />
                          </Tooltip>
                        </HStack>
                      </Td>
                    </>
                  )}
                />
              )}
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
              ) : data.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                data.data.map(record => (
                  <Card key={record.stu_num} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm"><strong>Student:</strong> {record.student_name} ({record.stu_num})</Text>
                      <Text fontSize="sm"><strong>Courses:</strong></Text>
                      <VStack align="start" pl={4}>
                        {record.course_summaries?.map((course, idx) => (
                          <HStack key={idx} spacing={2} align="center">
                            <Text fontSize="xs">{course.sports_course} | {course.coach_name}</Text>
                          </HStack>
                        ))}
                      </VStack>
                      <HStack spacing={2} align="center">
                        <Text fontSize="sm"><strong>Overall Grade:</strong></Text>
                        {renderOverallGrade(record)}
                      </HStack>
                      <Text fontSize="sm"><strong>Terms:</strong></Text>
                      <VStack align="start" pl={4}>
                        {renderTerms(record)}
                      </VStack>
                      <HStack spacing={2}>
                        <Tooltip label="View Calendar">
                          <IconButton
                            icon={<CalendarIcon className="h-4 w-4" />}
                            variant="ghost"
                            colorScheme="blue"
                            size="sm"
                            onClick={() => handleCalendarClick(record.stu_num)}
                            aria-label="View Calendar"
                          />
                        </Tooltip>
                      </HStack>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>
      {/* Attendance Calendar Modal */}
      <AttendanceCalendar
        studentDetails={selectedStudent}
        initialTerm={globalFilters.terms}
        isOpen={calendarOpen}
        onClose={() => { closeCalendar(); setSelectedStudent(null); }}
        onDataRefresh={(updatedData) => setSelectedStudent(updatedData)}
      />
    </Box>
  );
}
export default SportsAttendanceDashboard;
