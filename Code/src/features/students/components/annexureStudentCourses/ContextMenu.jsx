// src/components/annexureStudentCourses/ContextMenu.jsx
import React from 'react';
import { Menu, MenuButton, MenuList, MenuItem, Box, Icon, Text } from '@chakra-ui/react';
import { EyeIcon } from '@heroicons/react/24/outline';

export default function ContextMenu({ isOpen, onClose, position, onViewDetails, studentLabel }) {
  if (!position) return null;

  return (
    <Menu isOpen={isOpen} onClose={onClose} closeOnSelect closeOnBlur>
      <MenuButton
        as={Box}
        position="fixed"
        top={`${position.y}px`}
        left={`${position.x}px`}
        width="1px"
        height="1px"
        pointerEvents="none"
      />
      <MenuList minW="240px" boxShadow="lg" zIndex={1500} py={1}>
        {studentLabel && (
          <Box px={3} py={1.5} mb={1} borderBottom="1px solid" borderColor="gray.100">
            <Text fontSize="10.5px" fontWeight={700} color="gray.500" textTransform="uppercase" letterSpacing="0.04em" noOfLines={1}>
              {studentLabel}
            </Text>
          </Box>
        )}
        <MenuItem icon={<Icon as={EyeIcon} boxSize={4} />} onClick={onViewDetails} fontSize="14px">
          View full details
        </MenuItem>
      </MenuList>
    </Menu>
  );
}
