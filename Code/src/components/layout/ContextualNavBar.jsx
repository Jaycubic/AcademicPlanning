// src/components/layout/ContextualNavBar.jsx
import React, { useMemo } from 'react'
import { Link as RouterLink, useLocation } from 'react-router-dom'
import {
    Box,
    Flex,
    HStack,
    Text,
    Icon,
    useColorModeValue,
    Container,
} from '@chakra-ui/react'
import { NAVIGATION_DATA } from '../../constants/navigation'
import { authService } from '../../services/authService'

const ContextualNavBar = () => {
    const location = useLocation()
    const user = authService.getCurrentUser()
    const role = user?.role

    // Find the active group based on current URL
    const activeGroup = useMemo(() => {
        return NAVIGATION_DATA.find(item => {
            if (item.type === 'group') {
                return item.children.some(child => location.pathname === child.href)
            }
            return false
        })
    }, [location.pathname])

    // Filter children based on user role
    const visibleChildren = useMemo(() => {
        if (!activeGroup || !role) return []
        return activeGroup.children.filter(child => child.roles.includes(role))
    }, [activeGroup, role])

    if (!activeGroup || visibleChildren.length === 0) return null

    const activePillBg = useColorModeValue(
        'linear-gradient(135deg, #1E3C72 0%, #2563eb 100%, #2A5298 50%)',
        'linear-gradient(135deg, #6B46C1 0%, #D53F8C 100%)' // Purple to Pink for Dark Mode
    )

    const barBg = useColorModeValue('white', 'gray.800')
    const barBorder = useColorModeValue('gray.200', 'gray.700')
    const inactiveHoverBg = useColorModeValue('gray.50', 'whiteAlpha.100')
    const inactiveTextColor = useColorModeValue('gray.600', 'gray.400')
    const inactiveIconColor = useColorModeValue('gray.500', 'gray.500')

    return (
        <Container maxW="container.xl" pt={0} px={4} mb={0}>
            <Flex
                bg={barBg}
                boxShadow="md"
                borderRadius="full"
                pl={2}
                pr={6}
                py={1.5}
                align="center"
                justify="flex-start"
                border="1px solid"
                borderColor={barBorder}
                backdropFilter="blur(16px)"
            >
                <HStack spacing={1} overflowX="auto" sx={{ '&::-webkit-scrollbar': { display: 'none' } }}>
                    {visibleChildren.map((child) => {
                        const isActive = location.pathname === child.href
                        return (
                            <Box
                                key={child.name}
                                as={RouterLink}
                                to={child.href}
                                position="relative"
                                py={2.5}
                                px={5}
                                borderRadius="full"
                                transition="all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)"
                                bgGradient={isActive ? activePillBg : 'transparent'}
                                boxShadow={isActive ? (useColorModeValue(
                                    '0 4px 12px rgba(37, 99, 235, 0.3)',
                                    '0 4px 12px rgba(213, 63, 140, 0.3)'
                                )) : 'none'}
                                _hover={!isActive ? {
                                    bg: inactiveHoverBg,
                                    transform: 'translateY(-2px)'
                                } : {
                                    transform: 'scale(1.02)'
                                }}
                            >
                                <HStack spacing={2.5}>
                                    <Icon
                                        as={child.icon}
                                        boxSize={4.5}
                                        color={isActive ? 'white' : inactiveIconColor}
                                        transition="all 0.3s"
                                    />
                                    <Text
                                        fontSize="sm"
                                        fontWeight={isActive ? 'bold' : '600'}
                                        color={isActive ? 'white' : inactiveTextColor}
                                        whiteSpace="nowrap"
                                        transition="all 0.3s"
                                        letterSpacing="tight"
                                    >
                                        {child.name}
                                    </Text>
                                </HStack>
                            </Box>
                        )
                    })}
                </HStack>
            </Flex>
        </Container>
    )
}

export default ContextualNavBar
