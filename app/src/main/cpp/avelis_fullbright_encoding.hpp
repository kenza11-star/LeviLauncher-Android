#pragma once
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>

namespace avelis::fullbright {
inline std::array<std::uint32_t, 3> returnLight(int strength) {
    if (strength < 1 || strength > 100) return {};
    // Encode the top 16 bits of a positive IEEE float with MOVZ, then FMOV and RET.
    // 100% uses the established full-light renderer value (1000.0f).
    const float light = 1.0f + 999.0f * static_cast<float>(strength) / 100.0f;
    std::uint32_t bits = 0;
    std::memcpy(&bits, &light, sizeof(bits));
    return {0x52a00000u | ((bits >> 16u) << 5u), 0x1e270000u, 0xd65f03c0u};
}
}
