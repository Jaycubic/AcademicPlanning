// src/components/planning/workspace/FacultyPicker.jsx
import {
  Box, HStack, VStack, Input, InputGroup, InputRightElement, Spinner,
  Divider, Text, Button, ButtonGroup, Popover, PopoverTrigger, PopoverContent,
  PopoverBody, Drawer, DrawerContent, DrawerBody, DrawerOverlay,
  useMediaQuery, useDisclosure,
} from '@chakra-ui/react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useFacultySearch } from '../../../hooks/planning/useFacultySearch';
import { facultyService } from '../../../services/planning/facultyService';
import { FacultyOptionRow } from './FacultyOptionRow';
import { FacultyPickerDetail } from './FacultyPickerDetail';
import { NewFacultyForm } from './NewFacultyForm';

/**
 * Faculty picker — Popover on desktop, bottom Drawer on mobile.
 * Props:
 *   role: 'PRIMARY' | 'SECONDARY'
 *   row: section row (for course code, credits)
 *   departmentId: number
 *   cycleId: number
 *   scopeDefault: 'my_dept' | 'all'
 *   onSelect(payload): callback
 *   onClose(): callback
 *   excludeFacultyId: number (PF can't equal SF)
 *   feedbackMap: Map
 */
export function FacultyPicker({
  role = 'PRIMARY',
  row,
  departmentId,
  cycleId,
  scopeDefault,
  onSelect,
  onClose,
  excludeFacultyId,
  feedbackMap,
  isAdmin,
  workload = 12,
}) {
  const [isMobile] = useMediaQuery('(max-width: 768px)');
  const [scope, setScope] = useState(
    scopeDefault ?? (role === 'SECONDARY' ? 'all' : 'my_dept')
  );
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [showInactive, setShowInactive] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const inputRef = useRef(null);

  const { results, isLoading, query, setQuery } = useFacultySearch({
    departmentId: scope === 'my_dept' ? departmentId : undefined,
    cycleId,
    scope,
  });

  // Suggestions when query is empty: courseHistory top 5
  useEffect(() => {
    if (query.length > 0 || !row?.course_code || !cycleId) return;
    facultyService.courseHistory(row.course_code, cycleId)
      .then((res) => setSuggestions(res?.data ?? []))
      .catch(() => setSuggestions([]));
  }, [row?.course_code, cycleId, query]);

  const displayList = query.length >= 2
    ? results.filter((f) => {
        if (!showInactive && f.is_active === false) return false;
        if (excludeFacultyId && f.faculty_id === excludeFacultyId) return false;
        return true;
      })
    : [];

  const suggestionList = query.length < 2 ? suggestions.slice(0, 5) : [];

  const allItems = displayList;

  function handleKey(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(i + 1, allItems.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (allItems[highlightIndex]) select(allItems[highlightIndex]);
    } else if (e.key === 'Escape') {
      onClose?.();
    }
  }

  function select(faculty) {
    onSelect({ faculty_id: faculty.faculty_id, employment_type: faculty.employment_type });
    onClose?.();
  }

  function handleTBD() {
    onSelect({ is_tbd: true });
    onClose?.();
  }

  function handleClear() {
    onSelect(null);
    onClose?.();
  }

  function handleNewFaculty(payload) {
    onSelect(payload);
    onClose?.();
  }

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, scope]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const highlighted = allItems[highlightIndex] ?? null;

  const content = (
    <HStack align="stretch" spacing={0} h="420px">
      {/* Left list */}
      <VStack align="stretch" spacing={0} w="320px" flexShrink={0} overflowY="hidden">
        {/* Search */}
        <Box p={2} borderBottom="1px solid" borderColor="gray.200">
          <InputGroup size="sm">
            <Input
              ref={inputRef}
              placeholder="Search by name or employee ID…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKey}
              autoComplete="off"
              aria-label="Search faculty"
              aria-activedescendant={highlighted ? `faculty-option-${highlighted.faculty_id}` : undefined}
              aria-live="polite"
            />
            {isLoading && (
              <InputRightElement>
                <Spinner size="xs" />
              </InputRightElement>
            )}
          </InputGroup>
          {/* Scope toggle */}
          <ButtonGroup size="xs" isAttached mt={1.5} w="100%">
            <Button
              flex={1}
              colorScheme={scope === 'my_dept' ? 'blue' : 'gray'}
              variant={scope === 'my_dept' ? 'solid' : 'outline'}
              onClick={() => setScope('my_dept')}
            >
              My department
            </Button>
            <Button
              flex={1}
              colorScheme={scope === 'all' ? 'blue' : 'gray'}
              variant={scope === 'all' ? 'solid' : 'outline'}
              onClick={() => setScope('all')}
            >
              All faculty
            </Button>
          </ButtonGroup>
        </Box>

        {/* Results list */}
        <Box flex={1} overflowY="auto" role="listbox">
          {/* Suggestions when no query */}
          {query.length < 2 && suggestionList.length > 0 && (
            <>
              <Box px={3} py={1.5} bg="gray.50">
                <Text fontSize="2xs" color="gray.500" fontWeight="semibold" textTransform="uppercase">
                  Suggested for {row?.course_code}
                </Text>
              </Box>
              {suggestionList.map((f, i) => (
                <FacultyOptionRow
                  key={f.faculty_id}
                  faculty={f}
                  isHighlighted={false}
                  feedbackData={feedbackMap?.get(f.faculty_id)}
                  workload={workload}
                  onClick={() => select(f)}
                />
              ))}
              <Box px={3} py={1.5} bg="gray.50">
                <Text fontSize="2xs" color="gray.500" fontStyle="italic">Type to search all faculty</Text>
              </Box>
            </>
          )}

          {/* Search results */}
          {displayList.map((f, i) => (
            <FacultyOptionRow
              key={f.faculty_id}
              faculty={f}
              isHighlighted={i === highlightIndex}
              feedbackData={feedbackMap?.get(f.faculty_id)}
              workload={workload}
              onMouseEnter={() => setHighlightIndex(i)}
              onClick={() => select(f)}
            />
          ))}

          {query.length >= 2 && !isLoading && displayList.length === 0 && (
            <Box p={3}>
              <Text fontSize="sm" color="gray.400">No results</Text>
            </Box>
          )}

          {/* Show inactive toggle — admin only */}
          {isAdmin && (
            <Box px={3} py={1.5} borderTop="1px solid" borderColor="gray.100">
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setShowInactive((v) => !v)}
              >
                {showInactive ? 'Hide inactive' : 'Show inactive'}
              </Button>
            </Box>
          )}
        </Box>

        {/* Footer actions */}
        <VStack align="stretch" spacing={0} borderTop="1px solid" borderColor="gray.200">
          {showNewForm ? (
            <NewFacultyForm onSubmit={handleNewFaculty} onCancel={() => setShowNewForm(false)} />
          ) : (
            <HStack p={2} spacing={1} wrap="wrap">
              <Button size="xs" variant="outline" colorScheme="yellow" onClick={handleTBD}>
                Mark as TBD
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setShowNewForm(true)}>
                Add unlisted name…
              </Button>
              {(row?.pf_name || row?.sf_name) && (
                <Button size="xs" variant="ghost" colorScheme="red" onClick={handleClear}>
                  Clear
                </Button>
              )}
            </HStack>
          )}
        </VStack>
      </VStack>

      {/* Right detail — hidden on mobile */}
      {!isMobile && (
        <>
          <Divider orientation="vertical" />
          <Box w="240px" overflowY="auto">
            <FacultyPickerDetail
              faculty={highlighted}
              courseCode={row?.course_code}
              row={row}
              feedbackMap={feedbackMap}
              workload={workload}
            />
          </Box>
        </>
      )}
    </HStack>
  );

  if (isMobile) {
    return (
      <Drawer isOpen onClose={onClose} placement="bottom">
        <DrawerOverlay />
        <DrawerContent borderTopRadius="xl" maxH="85vh">
          <DrawerBody p={0}>{content}</DrawerBody>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Box
      bg="white"
      borderRadius="lg"
      border="1px solid"
      borderColor="gray.200"
      boxShadow="lg"
      overflow="hidden"
      w="560px"
    >
      {content}
    </Box>
  );
}
