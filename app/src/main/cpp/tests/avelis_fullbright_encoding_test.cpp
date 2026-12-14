#include "avelis_fullbright_encoding.hpp"
#include <cassert>
#include <cmath>
int main() {
    using avelis::fullbright::returnLight;
    assert(returnLight(0)[0]==0);
    assert(returnLight(101)[0]==0);
    float previous=0;
    for(int i=1;i<=100;i++){
        auto code=returnLight(i);
        assert((code[0]&0xffe0001fu)==0x52a00000u);
        assert(code[1]==0x1e270000u && code[2]==0xd65f03c0u);
        std::uint32_t bits=((code[0]>>5)&0xffffu)<<16;
        float value;std::memcpy(&value,&bits,sizeof(value));
        assert(std::isfinite(value)&&value>=previous);
        previous=value;
    }
    assert(previous==1000.0f);
}
