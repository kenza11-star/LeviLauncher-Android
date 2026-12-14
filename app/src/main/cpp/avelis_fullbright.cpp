#include <jni.h>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <array>
#include <mutex>
#include <sys/mman.h>
#include <unistd.h>
#include "avelis_fullbright_encoding.hpp"

namespace {
std::mutex applyLock;
bool applied = false;

// Instruction signature from BedrockTools' Fullbright resolver (MIT).
// Source: https://github.com/QYCottage/BedrockTools/blob/4e44324d215987e1bef5cbe249151c844b678d1d/src/sdk/memory/Signatures.cpp
// Use word masks on aligned executable memory and require exactly one match.
struct Word { std::uint32_t value, mask; };
constexpr Word pattern[] = {
    {0xa9000000,0xff000000},{0x910003fd,0xffffffff},{0xf9000000,0xff000000},
    {0x52000000,0xff000000},{0xf9000000,0xff000000},{0xd63f0100,0xffffffff},
    {0xa8000000,0xff000000},{0,0},{0xa9000000,0xff000000},
    {0xf9000000,0xff000000},{0x910003fd,0xffffffff},{0xf9000000,0xff000000},
    {0x2a0103f3,0xffffffff},{0x52000000,0xff000000},{0xf9000000,0xff000000},
    {0xd63f0100,0xffffffff},{0x2a1303e1,0xffffffff},{0xf9000000,0xff000000},
    {0xa8000000,0xff000000},{0,0},{0xa9000000,0xff000000},{0xa9000000,0xff000000}
};

std::uintptr_t findUnique() {
    FILE* maps = std::fopen("/proc/self/maps", "r");
    if (!maps) return 0;
    char line[4096];
    std::uintptr_t target = 0;
    while (std::fgets(line, sizeof(line), maps)) {
        unsigned long lo=0, hi=0;
        char permissions[5]{};
        if (std::sscanf(line, "%lx-%lx %4s", &lo, &hi, permissions) != 3 ||
            permissions[0]!='r' || permissions[1]!='-' || permissions[2]!='x' ||
            !std::strstr(line, "/libminecraftpe.so") || hi <= lo ||
            hi-lo < sizeof(pattern)/sizeof(Word)*4) continue;
        const auto last=hi-sizeof(pattern)/sizeof(Word)*4;
        for (auto ptr=(lo+3)&~3ul; ptr<=last; ptr+=4) {
            const auto* code=reinterpret_cast<const std::uint32_t*>(ptr);
            if (code[1]!=pattern[1].value || code[5]!=pattern[5].value) continue;
            bool match=true;
            for (std::size_t i=0;i<sizeof(pattern)/sizeof(Word);++i) {
                if ((code[i]&pattern[i].mask)!=pattern[i].value) { match=false; break; }
            }
            if (!match) continue;
            if (target!=0 && target!=ptr) { std::fclose(maps); return 0; }
            target=ptr;
        }
    }
    std::fclose(maps);
    return target;
}
}

extern "C" JNIEXPORT jint JNICALL
Java_org_levimc_launcher_core_minecraft_AvelisFullbright_nativePrepare(JNIEnv*, jclass, jint strength) {
#if !defined(__aarch64__)
    return -1;
#else
    std::lock_guard<std::mutex> lock(applyLock);
    if (applied) return 1;
    if (strength<1 || strength>100) return -2;
    const auto address=findUnique();
    if (!address) return -1;
    const auto patch=avelis::fullbright::returnLight(strength);
    const long pageSize=sysconf(_SC_PAGESIZE);
    if (pageSize<=0) return -2;
    const auto page=address-(address%static_cast<std::uintptr_t>(pageSize));
    if (address-page+sizeof(patch)>static_cast<std::uintptr_t>(pageSize)) return -2;
    void* location=reinterpret_cast<void*>(address);
    std::array<std::uint32_t,3> old{};
    std::memcpy(old.data(),location,sizeof(old));
    if (mprotect(reinterpret_cast<void*>(page),pageSize,PROT_READ|PROT_WRITE|PROT_EXEC)!=0) return -2;
    std::memcpy(location,patch.data(),sizeof(patch));
    __builtin___clear_cache(reinterpret_cast<char*>(address),reinterpret_cast<char*>(address+sizeof(patch)));
    if (mprotect(reinterpret_cast<void*>(page),pageSize,PROT_READ|PROT_EXEC)!=0) {
        std::memcpy(location,old.data(),sizeof(old));
        __builtin___clear_cache(reinterpret_cast<char*>(address),reinterpret_cast<char*>(address+sizeof(old)));
        mprotect(reinterpret_cast<void*>(page),pageSize,PROT_READ|PROT_EXEC);
        return -2;
    }
    applied=true;
    return 1;
#endif
}
