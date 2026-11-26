// components/communication/EmailComposerModal.jsx
// v2 — NominationView-inspired two-panel Gmail-style compose modal.
// ┌─────────────────────────────────────────────────────────────┐
// │  Gradient header: student photo · name · CGPA · shortfall   │
// ├─────────────────┬───────────────────────────────────────────┤
// │  LEFT PANEL     │  RIGHT PANEL                              │
// │  • Profile card │  • Template tabs (from Rust API)          │
// │  • Shortfall    │  • From/To/CC/Subject fields              │
// │  • Comm history │  • Rich-text body editor                  │
// │                 │  • Attachments                            │
// ├─────────────────┴───────────────────────────────────────────┤
// │  Footer: Cancel · Send                                      │
// └─────────────────────────────────────────────────────────────┘
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalCloseButton,
  Box, Flex, HStack, VStack, Text, Badge, Icon, Avatar, Tooltip,
  Button, Input, Select, Spinner,
} from '@chakra-ui/react';
import {
  EnvelopeIcon, PaperAirplaneIcon, ExclamationTriangleIcon,
  PaperClipIcon, XMarkIcon, UserGroupIcon, LockClosedIcon,
  ExclamationCircleIcon, CheckCircleIcon,
} from '@heroicons/react/24/outline';
import StudentHistoryPanel from '../../../../components/communication/StudentHistoryPanel';
import { communicationService } from '../../services/communicationService';

// Academic Deep Blue — trustworthy, premium, institutional
const GRADIENT = 'linear-gradient(135deg, #1E3C72 0%, #2A5298 50%, #2563EB 100%)';

// ─── Plain-text → Editor HTML converter ──────────────────────────────────────
// Templates stored in DB are plain text with \n line breaks and • bullets.
// contentEditable innerHTML needs proper HTML for formatting to work.
function toEditorHtml(text) {
  if (!text) return '';
  // Already HTML — pass through
  if (/<[a-z][\s\S]*?>/i.test(text)) return text;

  const lines = text.split('\n');
  const result = [];
  let bulletsBuf = [];

  const flushBullets = () => {
    if (bulletsBuf.length === 0) return;
    result.push(`<ul style="margin:4px 0;padding-left:22px">${
      bulletsBuf.map(b => `<li>${b}</li>`).join('')
    }</ul>`);
    bulletsBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Bullet lines starting with •, -, *, or ·
    if (/^\s*[•\-\*·]\s+/.test(line)) {
      bulletsBuf.push(line.replace(/^\s*[•\-\*·]\s+/, '').trim());
      continue;
    }
    flushBullets();

    if (line.trim() === '') {
      // Empty line = paragraph break (skip consecutive empties)
      if (result.length > 0 && result[result.length - 1] !== '<p></p>') {
        result.push('<p></p>');
      }
    } else {
      result.push(`<p>${line.trim()}</p>`);
    }
  }
  flushBullets();
  return result.join('');
}

// ─── TagInput (like NominationView) ──────────────────────────────────────────
const isValidEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim());

function TagInput({ tags, setTags, placeholder }) {
  const [input, setInput] = useState('');
  const invalid = input.length > 3 && !isValidEmail(input);

  const addTag = val => {
    const email = val.trim().toLowerCase();
    if (!isValidEmail(email)) return;
    if (!tags.includes(email)) setTags(prev => [...prev, email]);
    setInput('');
  };
  const handleKeyDown = e => {
    if (['Enter', ',', 'Tab'].includes(e.key)) { e.preventDefault(); addTag(input); }
    if (e.key === 'Backspace' && !input && tags.length) setTags(prev => prev.slice(0, -1));
  };

  return (
    <Box border="1px solid" borderColor={invalid ? '#FCA5A5' : '#CBD5E1'} borderRadius="8px"
      p="6px" minH="36px" display="flex" flexWrap="wrap" gap="4px" alignItems="center"
      bg="white" _focusWithin={{ borderColor: '#3B82F6', boxShadow: '0 0 0 2px #BFDBFE' }}>
      {tags.map(tag => (
        <HStack key={tag} bg="#EFF6FF" color="#1D4ED8" borderRadius="full"
          px={2} py="2px" spacing={1} fontSize="11px" fontWeight={500} flexShrink={0}>
          <Text lineHeight="1.4">{tag}</Text>
          <Box as="button" onClick={() => setTags(prev => prev.filter(t => t !== tag))}
            _hover={{ color: '#DC2626' }} lineHeight={1} display="flex" alignItems="center">
            <XMarkIcon style={{ width: 10, height: 10 }} />
          </Box>
        </HStack>
      ))}
      <Input variant="unstyled" value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={handleKeyDown} onBlur={() => addTag(input)}
        placeholder={tags.length === 0 ? placeholder : ''}
        fontSize="12px" flex="1" minW="130px" px={1} h="auto" />
    </Box>
  );
}

// ─── Gmail-style Rich Text Editor ────────────────────────────────────────────
function RichEditor({ editorRef }) {
  const colorRef    = useRef(null);
  const hlRef       = useRef(null);
  const [showVars,  setShowVars]  = useState(false);
  const varsRef     = useRef(null);

  const exec = useCallback((cmd, val = null) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
  }, [editorRef]);

  const insertVariable = useCallback((varName) => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, `{{${varName}}}`);
    setShowVars(false);
  }, [editorRef]);

  // Close variable dropdown when clicking outside
  useEffect(() => {
    if (!showVars) return;
    const handler = (e) => {
      if (varsRef.current && !varsRef.current.contains(e.target)) setShowVars(false);
    };
    const tid = setTimeout(() => document.addEventListener('mousedown', handler), 50);
    return () => { clearTimeout(tid); document.removeEventListener('mousedown', handler); };
  }, [showVars]);

  const Sep = () => <Box w="1px" h="20px" bg="#E2E8F0" mx={0.5} flexShrink={0} alignSelf="center" />;

  const Btn = ({ label, cmd, val, title, style = {}, active = false }) => (
    <Tooltip label={title} hasArrow openDelay={400} fontSize="11px" placement="top">
      <Box as="button" onMouseDown={e => { e.preventDefault(); exec(cmd, val); }}
        px="7px" h="26px" borderRadius="5px" display="flex" alignItems="center"
        justifyContent="center" fontSize="12px" fontFamily="mono" flexShrink={0}
        bg={active ? '#EFF6FF' : 'transparent'}
        color={active ? '#2563EB' : '#374151'}
        style={style}
        _hover={{ bg: '#F1F5F9' }} transition="background 0.1s">
        {label}
      </Box>
    </Tooltip>
  );

  const VARS = [
    { key: 'student_name',      label: '👤 Student Name' },
    { key: 'batch',             label: '🎓 Batch' },
    { key: 'shortfall_details', label: '⚠ Shortfall Details' },
    { key: 'sender_name',       label: '✍ Sender Name' },
  ];

  return (
    <Box border="1px solid #E2E8F0" borderRadius="10px" overflow="hidden"
      display="flex" flexDirection="column" h="full" bg="white">

      {/* ── Toolbar ── */}
      <Box bg="#F8FAFC" px={2} py="6px" borderBottom="1px solid #E2E8F0"
        flexShrink={0}>
        {/* Row 1: History + Font size + Text formatting + Color */}
        <HStack spacing={0} flexWrap="nowrap" overflowX="auto" mb="4px"
          sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
          {/* Undo / Redo */}
          <Btn label="↩" cmd="undo" title="Undo (Ctrl+Z)" />
          <Btn label="↪" cmd="redo" title="Redo (Ctrl+Y)" />
          <Sep />
          {/* Font size */}
          <Tooltip label="Font size" hasArrow fontSize="11px" placement="top">
            <Box as="select" h="26px" fontSize="11px" borderRadius="5px" bg="transparent"
              border="1px solid #E2E8F0" px={1} color="#374151" flexShrink={0}
              cursor="pointer" _hover={{ borderColor: '#CBD5E1' }}
              onMouseDown={e => e.stopPropagation()}
              onChange={e => { editorRef.current?.focus(); document.execCommand('fontSize', false, e.target.value); }}>
              <option value="1">10px</option>
              <option value="2">12px</option>
              <option value="3" selected>14px</option>
              <option value="4">16px</option>
              <option value="5">18px</option>
              <option value="6">20px</option>
            </Box>
          </Tooltip>
          <Sep />
          {/* Bold / Italic / Underline / Strikethrough */}
          <Btn label="B" cmd="bold" title="Bold" style={{ fontWeight: 900 }} />
          <Btn label="I" cmd="italic" title="Italic" style={{ fontStyle: 'italic' }} />
          <Btn label="U" cmd="underline" title="Underline" style={{ textDecoration: 'underline' }} />
          <Btn label="S" cmd="strikeThrough" title="Strikethrough" style={{ textDecoration: 'line-through' }} />
          <Sep />
          {/* Text color */}
          <Tooltip label="Text color" hasArrow fontSize="11px" placement="top">
            <Box as="button" onMouseDown={e => { e.preventDefault(); colorRef.current?.click(); }}
              px="7px" h="26px" borderRadius="5px" display="flex" alignItems="center"
              gap="3px" flexShrink={0} _hover={{ bg: '#F1F5F9' }}>
              <Box w="14px" h="14px" borderRadius="3px" bg="#374151" />
              <Box as="span" fontSize="9px" color="#9CA3AF">▼</Box>
            </Box>
          </Tooltip>
          <input ref={colorRef} type="color" hidden defaultValue="#111827"
            onChange={e => { editorRef.current?.focus(); document.execCommand('foreColor', false, e.target.value); }} />
          {/* Highlight */}
          <Tooltip label="Highlight" hasArrow fontSize="11px" placement="top">
            <Box as="button" onMouseDown={e => { e.preventDefault(); hlRef.current?.click(); }}
              px="7px" h="26px" borderRadius="5px" display="flex" alignItems="center"
              gap="3px" flexShrink={0} _hover={{ bg: '#F1F5F9' }}>
              <Box w="14px" h="10px" borderRadius="2px" bg="#FDE68A" borderBottom="2px solid #D97706" />
              <Box as="span" fontSize="9px" color="#9CA3AF">▼</Box>
            </Box>
          </Tooltip>
          <input ref={hlRef} type="color" hidden defaultValue="#FEF08A"
            onChange={e => { editorRef.current?.focus(); document.execCommand('hiliteColor', false, e.target.value); }} />
          <Sep />
          {/* Alignment */}
          <Btn label="⇤" cmd="justifyLeft"   title="Align left" />
          <Btn label="≡" cmd="justifyCenter" title="Align center" />
          <Btn label="⇥" cmd="justifyRight"  title="Align right" />
          <Sep />
          {/* Lists */}
          <Btn label="•" cmd="insertUnorderedList" title="Bullet list" />
          <Btn label="1." cmd="insertOrderedList"  title="Numbered list" />
          <Sep />
          {/* Variable insert */}
          <Box position="relative" flexShrink={0} ref={varsRef}>
            <Tooltip label="Insert personalization variable" hasArrow fontSize="11px" placement="top">
              <Box as="button"
                onMouseDown={e => { e.preventDefault(); setShowVars(p => !p); }}
                px={2} h="26px" borderRadius="5px" display="flex" alignItems="center"
                gap="4px" fontSize="11px" fontWeight={600} color="#6B21A8"
                bg={showVars ? '#F5F3FF' : 'transparent'}
                border={`1px solid ${showVars ? '#A78BFA' : 'transparent'}`}
                _hover={{ bg: '#F5F3FF' }}>
                {'{}'} <Box as="span" fontSize="9px">▼</Box>
              </Box>
            </Tooltip>
            {showVars && (
              <Box position="absolute" top="30px" left={0} bg="white" border="1px solid #E2E8F0"
                borderRadius="8px" boxShadow="0 8px 24px rgba(0,0,0,0.12)" zIndex={9999}
                minW="180px" py={1} overflow="hidden">
                <Text px={3} py="4px" fontSize="9px" fontWeight={700} textTransform="uppercase"
                  letterSpacing="0.06em" color="#9CA3AF">Insert Variable</Text>
                {VARS.map(v => (
                  <Box key={v.key} as="button" w="full" textAlign="left" px={3} py="8px"
                    fontSize="12px" color="#374151" _hover={{ bg: '#F5F3FF', color: '#6B21A8' }}
                    onClick={() => insertVariable(v.key)} display="block">
                    {v.label}
                    <Text as="span" fontSize="10px" color="#A78BFA" ml={2}
                      fontFamily="mono">{`{{${v.key}}}`}</Text>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
          <Sep />
          <Btn label="✕" cmd="removeFormat" title="Clear all formatting" style={{ color: '#9CA3AF' }} />
        </HStack>
      </Box>

      {/* ── Editable body ── */}
      <Box
        ref={editorRef} contentEditable suppressContentEditableWarning
        flex={1} px={4} py={3} outline="none" overflowY="auto"
        fontSize="14px" lineHeight="1.8" minH="180px" bg="white"
        sx={{
          '& h3': { fontSize: '17px', fontWeight: '700', mt: '10px', mb: '4px', color: '#111827' },
          '& h4': { fontSize: '15px', fontWeight: '600', mt: '8px', mb: '4px' },
          '& ul': { pl: '24px', my: '4px' },
          '& ol': { pl: '24px', my: '4px' },
          '& p':  { my: '3px' },
          '& a':  { color: '#2563EB', textDecoration: 'underline' },
          '&:empty:before': { content: 'attr(data-placeholder)', color: '#CBD5E1', pointerEvents: 'none' },
        }}
        data-placeholder="Compose your message here…"
      />
    </Box>
  );
}

// ─── Attachment chip ──────────────────────────────────────────────────────────
function AttachChip({ file, onRemove }) {
  const kb = (file.size / 1024).toFixed(0);
  return (
    <HStack bg="#F1F5F9" borderRadius="full" px={3} py={1} spacing={2} flexShrink={0}>
      <Icon as={PaperClipIcon} boxSize={3} color="#6B7280" />
      <Text fontSize="11px" fontWeight={500} color="#374151" maxW="140px" isTruncated>{file.name}</Text>
      <Text fontSize="10px" color="#9CA3AF">{kb}KB</Text>
      <Box as="button" onClick={onRemove} _hover={{ color: '#DC2626' }} color="#9CA3AF">
        <XMarkIcon style={{ width: 10, height: 10 }} />
      </Box>
    </HStack>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function EmailComposerModal({
  isOpen, onClose,
  selectedRow, studentHistory, historyLoading,
  messageTypes, emailConfigs,
  emailForm, onFormChange,
  sending, onSend,
}) {
  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const [ccList,       setCcList]       = useState([]);
  const [attachments,  setAttachments]  = useState([]);
  const [activeTab,    setActiveTab]    = useState(null);
  const [parentLoading, setParentLoading] = useState(false);

  // Reset on open
  useEffect(() => {
    if (isOpen) {
      setCcList([]);
      setAttachments([]);
      setActiveTab(null);
      if (editorRef.current) editorRef.current.innerHTML = '';
    }
  }, [isOpen]);

  // Auto-select first template tab on open if messageTypes loaded
  useEffect(() => {
    if (isOpen && messageTypes.length > 0 && !activeTab) {
      setActiveTab(messageTypes[0].code);
    }
  }, [isOpen, messageTypes]);

  // When tab changes, inject template into editor + fill subject
  const handleTabChange = useCallback((code) => {
    if (!selectedRow) return;
    setActiveTab(code);
    const mt = messageTypes.find(m => m.code === code);
    if (!mt) return;

    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const render = tpl => (tpl || '')
      .replace(/\{\{student_name\}\}/g,      selectedRow.student_name || '')
      .replace(/\{\{batch\}\}/g,             selectedRow.batch || '')
      .replace(/\{\{shortfall_details\}\}/g, selectedRow.shortfall_comment || '(No shortfall details recorded)')
      .replace(/\{\{sender_name\}\}/g,       user?.username || 'Academic Planning Office');

    onFormChange({ messageTypeCode: code, subject: render(mt.default_subject) });

    // Inject personalised body — convert plain-text to HTML if needed
    const rawBody = render(mt.default_body);
    const bodyHtml = toEditorHtml(rawBody);
    if (editorRef.current) {
      editorRef.current.innerHTML = bodyHtml;
    }
  }, [messageTypes, selectedRow, onFormChange]);

  // Trigger handleTabChange when activeTab changes
  useEffect(() => {
    if (activeTab && isOpen) handleTabChange(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Add parents to CC
  const handleAddParents = useCallback(() => {
    if (!selectedRow) return;
    setParentLoading(true);
    const emails = [selectedRow.father_email, selectedRow.mother_email]
      .filter(e => e && isValidEmail(e) && !ccList.includes(e.toLowerCase()));
    if (emails.length > 0) {
      setCcList(prev => [...prev, ...emails.map(e => e.toLowerCase())]);
    }
    setParentLoading(false);
  }, [selectedRow, ccList]);

  // File picker
  const handleFilePick = (e) => {
    const files = Array.from(e.target.files || []);
    setAttachments(prev => [...prev, ...files]);
    e.target.value = '';
  };

  // Build and send
  const handleSend = useCallback(() => {
    if (!selectedRow) return;
    const body = editorRef.current?.innerHTML || '';
    onSend({ ccList, attachments, body });
  }, [selectedRow, ccList, attachments, onSend]);

  if (!selectedRow) return null;

  const cgpa       = parseFloat(selectedRow.cgpa);
  const hasSF      = !!selectedRow.shortfall_comment;
  const photoUrl   = communicationService.getStudentPhotoUrl(selectedRow.student_id);
  const hasEmail   = !!selectedRow.student_email;
  const hasConfigs = emailConfigs.filter(c => c.is_active).length > 0;
  const parentHasEmail = !!(selectedRow.father_email || selectedRow.mother_email);

  const canSend = activeTab && hasEmail && hasConfigs && emailForm.subject;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl"
      closeOnOverlayClick={!sending} isCentered>
      <ModalOverlay backdropFilter="blur(6px)" bg="rgba(0,0,0,0.45)" />
      <ModalContent borderRadius="16px" overflow="hidden" maxH="92vh" m={4}
        boxShadow="0 32px 80px rgba(0,0,0,0.25)" bg="white">

        {/* ── Gradient header ─────────────────────────────────────────────── */}
        <Box style={{ background: GRADIENT }} px={6} py={4} flexShrink={0}>
          <ModalCloseButton color="rgba(255,255,255,0.7)" top={3} right={4}
            _hover={{ bg: 'rgba(255,255,255,0.15)' }} borderRadius="8px"
            isDisabled={sending} />
          <Flex align="center" gap={4}>
            <Avatar size="md" name={selectedRow.student_name} src={photoUrl}
              border="2px solid rgba(255,255,255,0.3)" boxShadow="md" flexShrink={0} />
            <Box flex={1} minW={0}>
              <HStack spacing={2} mb={1}>
                <Icon as={EnvelopeIcon} boxSize={4} color="rgba(255,255,255,0.7)" />
                <Text fontSize="11px" color="rgba(255,255,255,0.7)"
                  textTransform="uppercase" letterSpacing="0.08em">Academic Intervention Communication</Text>
              </HStack>
              <Text fontSize="18px" fontWeight={900} color="white" lineHeight={1.2}>
                {selectedRow.student_name}
              </Text>
              <HStack spacing={2} mt={1} flexWrap="wrap">
                <Text fontSize="11px" color="rgba(255,255,255,0.6)" fontFamily="mono">
                  {selectedRow.student_id}
                </Text>
                <Badge bg="rgba(255,255,255,0.15)" color="white" borderRadius="4px"
                  fontSize="10px" px={2}>Batch {selectedRow.batch}</Badge>
                {hasSF && (
                  <Badge bg="rgba(252,165,165,0.2)" color="#FCA5A5" borderRadius="4px"
                    fontSize="10px" px={2}>Has shortfall</Badge>
                )}
              </HStack>
            </Box>
          </Flex>
        </Box>

        {/* ── Template tab strip ──────────────────────────────────────────── */}
        <Box px={5} py={2} borderBottom="1px solid #E2E8F0" bg="#F8FAFC" flexShrink={0}>
          {messageTypes.length === 0 ? (
            <HStack spacing={2}>
              <Spinner size="xs" color="#3B82F6" />
              <Text fontSize="11px" color="#9CA3AF">Loading message templates…</Text>
            </HStack>
          ) : (
            <HStack spacing={2} overflowX="auto" flexWrap="nowrap"
              sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
              <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                letterSpacing="0.07em" color="#9CA3AF" flexShrink={0} mr={1}>
                Template:
              </Text>
              {messageTypes.map(mt => {
                const isActive = activeTab === mt.code;
                return (
                  <Box key={mt.code} as="button"
                    px={3} py="6px" borderRadius="20px" whiteSpace="nowrap" flexShrink={0}
                    bg={isActive ? '#2563EB' : 'white'}
                    border={`1px solid ${isActive ? '#2563EB' : '#CBD5E1'}`}
                    color={isActive ? 'white' : '#374151'}
                    fontSize="12px" fontWeight={isActive ? 700 : 500}
                    boxShadow={isActive ? '0 2px 8px rgba(37,99,235,0.3)' : 'none'}
                    transition="all 0.15s ease"
                    _hover={{ borderColor: '#3B82F6', color: isActive ? 'white' : '#1D4ED8' }}
                    onClick={() => setActiveTab(mt.code)}>
                    {mt.label}
                  </Box>
                );
              })}
            </HStack>
          )}
        </Box>

        {/* ── Main body ────────────────────────────────────────────────────── */}
        <Flex h="calc(92vh - 220px)" overflow="hidden">

          {/* LEFT PANEL: Profile + History */}
          <Box w="290px" flexShrink={0} bg="#F8FAFC" borderRight="1px solid #E2E8F0"
            display="flex" flexDirection="column" overflow="hidden">

            {/* Profile card */}
            <Box p={4} borderBottom="1px solid #E8F0FE" flexShrink={0}>
              <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                letterSpacing="0.07em" color="#9CA3AF" mb={3}>Student Profile</Text>
              <VStack align="stretch" spacing={2}>
                {[
                  { label: 'Major', value: selectedRow.major },
                  { label: 'Minor', value: selectedRow.minor },
                  { label: 'Total Credits', value: selectedRow.total_earned_credits },
                ].filter(f => f.value).map(f => (
                  <Flex key={f.label} justify="space-between" align="flex-start">
                    <Text fontSize="10px" color="#9CA3AF" flexShrink={0} mr={2}>{f.label}</Text>
                    <Text fontSize="11px" fontWeight={600} color="#374151"
                      textAlign="right" isTruncated maxW="170px">{f.value}</Text>
                  </Flex>
                ))}
              </VStack>
              {hasSF && (
                <Box mt={3} p={3} bg="#FFF7ED" border="1px solid #FED7AA"
                  borderLeft="3px solid #EA580C" borderRadius="6px">
                  <HStack mb={1} spacing={1}>
                    <Icon as={ExclamationTriangleIcon} boxSize={3} color="#EA580C" />
                    <Text fontSize="9px" fontWeight={700} textTransform="uppercase"
                      color="#EA580C" letterSpacing="0.05em">Shortfall</Text>
                  </HStack>
                  <Text fontSize="11px" color="#9A3412" lineHeight={1.6} noOfLines={4}>
                    {selectedRow.shortfall_comment}
                  </Text>
                </Box>
              )}
            </Box>

            {/* Communication history */}
            <Box flex={1} overflow="hidden" display="flex" flexDirection="column">
              <Box px={4} pt={3} pb={2} flexShrink={0}>
                <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                  letterSpacing="0.07em" color="#9CA3AF">Prior Communications</Text>
              </Box>
              <Box flex={1} overflowY="auto" px={4}
                sx={{ '&::-webkit-scrollbar': { width: '4px' }, '&::-webkit-scrollbar-thumb': { bg: '#CBD5E1', borderRadius: '4px' } }}>
                {historyLoading ? (
                  <HStack spacing={2} py={2}>
                    <Spinner size="xs" color="#3B82F6" />
                    <Text fontSize="11px" color="#9CA3AF">Loading history…</Text>
                  </HStack>
                ) : studentHistory?.logs?.length > 0 ? (
                  <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} compact />
                ) : (
                  <VStack spacing={2} py={4} align="center">
                    <Icon as={CheckCircleIcon} boxSize={6} color="#D1FAE5" />
                    <Text fontSize="11px" color="#9CA3AF" textAlign="center">
                      No prior emails sent
                    </Text>
                  </VStack>
                )}
              </Box>
            </Box>
          </Box>

          {/* RIGHT PANEL: Compose area */}
          <Flex flex={1} flexDirection="column" overflow="hidden">

            {/* Fields */}
            <Box px={5} pt={4} pb={3} borderBottom="1px solid #E2E8F0" flexShrink={0}>
              <VStack spacing={0} align="stretch" divider={<Box h="1px" bg="#F1F5F9" />}>

                {/* From */}
                <HStack py={2.5} align="center" spacing={3}>
                  <Text fontSize="11px" fontWeight={700} color="#9CA3AF" w="56px"
                    flexShrink={0} whiteSpace="nowrap" textTransform="uppercase" letterSpacing="0.06em">From</Text>
                  {!hasConfigs ? (
                    <Tooltip
                      label="No sender email configured. Click the ⚙ icon in the dashboard header to set up SMTP."
                      hasArrow placement="right" fontSize="12px">
                      <HStack spacing={2} opacity={0.6} cursor="not-allowed">
                        <Icon as={ExclamationCircleIcon} boxSize={4} color="#DC2626" />
                        <Text fontSize="12px" color="#DC2626">
                          No sender configured — set up in ⚙ Email Config
                        </Text>
                      </HStack>
                    </Tooltip>
                  ) : emailConfigs.filter(c => c.is_active).length === 1 ? (
                    <Text fontSize="12px" color="#374151" fontWeight={500}>
                      {emailConfigs.find(c => c.is_active)?.email_user}{' '}
                      <Text as="span" color="#9CA3AF">({emailConfigs.find(c => c.is_active)?.label})</Text>
                    </Text>
                  ) : (
                    <Select size="sm" variant="unstyled" flex={1} fontSize="12px" fontWeight={500}
                      value={emailForm.emailConfigId}
                      onChange={e => onFormChange({ emailConfigId: e.target.value })}>
                      {emailConfigs.filter(c => c.is_active).map(c => (
                        <option key={c.id} value={c.id}>
                          {c.email_user} ({c.label}){c.is_default ? ' ★' : ''}
                        </option>
                      ))}
                    </Select>
                  )}
                </HStack>

                {/* To — auto-filled, locked */}
                <HStack py={2.5} align="center" spacing={3}>
                  <Text fontSize="11px" fontWeight={700} color="#9CA3AF" w="56px"
                    flexShrink={0} whiteSpace="nowrap" textTransform="uppercase" letterSpacing="0.06em">To</Text>
                  <HStack flex={1}>
                    <HStack bg="#EFF6FF" borderRadius="full" px={3} py={1} spacing={2}>
                      <Text fontSize="12px" fontWeight={600} color="#1D4ED8">
                        {selectedRow.student_email || selectedRow.student_name}
                      </Text>
                      {!selectedRow.student_email && (
                        <Tooltip label="Student email not in snapshot — re-save the snapshot to include emails." hasArrow fontSize="11px">
                          <Icon as={ExclamationCircleIcon} boxSize={3} color="#D97706" />
                        </Tooltip>
                      )}
                    </HStack>
                    <Tooltip label="Recipient is the student on record" hasArrow fontSize="11px">
                      <Icon as={LockClosedIcon} boxSize={3.5} color="#9CA3AF" />
                    </Tooltip>
                  </HStack>
                </HStack>

                {/* CC */}
                <HStack py={2.5} align="flex-start" spacing={3}>
                  <Text fontSize="11px" fontWeight={700} color="#9CA3AF" w="52px"
                    flexShrink={0} textTransform="uppercase" letterSpacing="0.06em" pt={1.5}>CC</Text>
                  <Box flex={1}>
                    <TagInput tags={ccList} setTags={setCcList} placeholder="Add CC email + Enter…" />
                    {parentHasEmail && (
                      <Button size="xs" leftIcon={<Icon as={UserGroupIcon} boxSize={3} />}
                        variant="ghost" colorScheme="purple" mt={1.5} borderRadius="full"
                        fontSize="10px" fontWeight={600} isLoading={parentLoading}
                        onClick={handleAddParents}
                        isDisabled={
                          [selectedRow.father_email, selectedRow.mother_email]
                            .filter(Boolean)
                            .every(e => ccList.includes(e?.toLowerCase()))
                        }>
                        + Add Parents
                        {selectedRow.father_email && <Text as="span" color="gray.400" ml={1}>({selectedRow.father_email})</Text>}
                        {selectedRow.mother_email && selectedRow.father_email !== selectedRow.mother_email && (
                          <Text as="span" color="gray.400" ml={1}>({selectedRow.mother_email})</Text>
                        )}
                      </Button>
                    )}
                    {!parentHasEmail && (
                      <Text fontSize="10px" color="#D1D5DB" mt={1}>
                        No parent emails in this snapshot
                      </Text>
                    )}
                  </Box>
                </HStack>

                {/* Subject */}
                <HStack py={2.5} align="center" spacing={3}>
                  <Text fontSize="11px" fontWeight={700} color="#9CA3AF" w="52px"
                    flexShrink={0} textTransform="uppercase" letterSpacing="0.06em">Subject</Text>
                  <Input value={emailForm.subject}
                    onChange={e => onFormChange({ subject: e.target.value })}
                    fontSize="13px" fontWeight={600} variant="unstyled" flex={1}
                    px={2} py={1} borderRadius="6px" border="1px solid transparent"
                    _hover={{ borderColor: '#E2E8F0' }}
                    _focus={{ border: '1px solid #3B82F6', boxShadow: 'none', bg: '#F8FAFF' }}
                    placeholder={activeTab ? 'Enter subject…' : 'Select a template to load subject'} />
                </HStack>
              </VStack>
            </Box>

            {/* Rich text body */}
            <Box flex={1} p={4} overflow="hidden" display="flex" flexDirection="column">
              {!activeTab ? (
                <Box flex={1} display="flex" alignItems="center" justifyContent="center"
                  bg="#F8FAFC" borderRadius="8px" border="1px dashed #CBD5E1">
                  <VStack spacing={2}>
                    <Text fontSize="14px" color="#9CA3AF" fontWeight={500}>
                      ← Select a template tab to get started
                    </Text>
                    <Text fontSize="12px" color="#CBD5E1">
                      The email body will be pre-filled and personalised for {selectedRow.student_name}
                    </Text>
                  </VStack>
                </Box>
              ) : (
                <RichEditor editorRef={editorRef} />
              )}
            </Box>

            {/* Attachments */}
            <Box px={5} pb={3} flexShrink={0}>
              <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilePick} />
              <HStack spacing={2} flexWrap="wrap">
                <Button size="xs" leftIcon={<Icon as={PaperClipIcon} boxSize={3} />}
                  variant="ghost" fontSize="11px" color="#6B7280" borderRadius="full"
                  onClick={() => fileInputRef.current?.click()}>
                  Attach file
                </Button>
                <Text fontSize="10px" color="#D1D5DB">
                  {attachments.length === 0 ? 'No attachments' : `${attachments.length} file${attachments.length > 1 ? 's' : ''} attached`}
                </Text>
                {attachments.map((file, i) => (
                  <AttachChip key={i} file={file}
                    onRemove={() => setAttachments(prev => prev.filter((_, j) => j !== i))} />
                ))}
              </HStack>
            </Box>
          </Flex>
        </Flex>

        {/* ── Footer ──────────────────────────────────────────────────────── */}
        <Box borderTop="1px solid #E2E8F0" px={5} py={3} bg="#FAFAFA" flexShrink={0}>
          <Flex justify="space-between" align="center">
            <Text fontSize="12px" color="#9CA3AF">
              {!activeTab ? 'Select a template to compose'
                : !hasConfigs ? '⚠ Configure a sender email first'
                : !hasEmail ? '⚠ No recipient email — re-save snapshot'
                : `Ready to send to ${selectedRow.student_email}${ccList.length > 0 ? ` + ${ccList.length} CC` : ''}`}
            </Text>
            <HStack spacing={3}>
              <Button size="sm" variant="ghost" onClick={onClose}
                isDisabled={sending} borderRadius="8px" color="#6B7280">
                Cancel
              </Button>
              <Button size="sm"
                leftIcon={<Icon as={PaperAirplaneIcon} boxSize={4} />}
                onClick={handleSend}
                isLoading={sending} loadingText="Sending…"
                isDisabled={!canSend || sending}
                borderRadius="8px" fontWeight={700} px={5} color="white"
                style={{ background: GRADIENT }}
                _hover={{ opacity: 0.9, transform: 'translateY(-1px)' }}
                _disabled={{ opacity: 0.4, cursor: 'not-allowed', transform: 'none' }}>
                Send Email
              </Button>
            </HStack>
          </Flex>
        </Box>
      </ModalContent>
    </Modal>
  );
}
